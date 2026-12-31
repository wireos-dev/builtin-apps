// The calendar's operations as MCP tools, for an AI agent that reaches
// the calendar through the system (WireOS's design decision 30). The
// arguments are checked against each tool's schema before its handler
// runs, and again by the calendar itself. A tool that changes the
// calendar asks the user first, once its arguments are found valid.

import { McpServer, type ObjectSchema, ToolError } from "wireos/mcp";
import type { Confirm, Question } from "../../shared/src/confirm.ts";
import {
  type CivilDate,
  civilAt,
  dateAt,
  isTimeZone,
  parseDate,
} from "../../shared/src/dates.ts";
import {
  type Region,
  formatDay,
  formatTime,
  regionOf,
} from "../../shared/src/region.ts";
import { fitted, shownNotes } from "../../shared/src/results.ts";
import {
  type CalendarEvent,
  CalendarError,
  type Calendar,
  type EventTime,
  MAX_NOTES_LENGTH,
  MAX_SEARCH_RESULTS,
  MAX_TITLE_LENGTH,
} from "./events.ts";

/** An event as the agent sees it: its times as ISO 8601 text. */
export interface ShownEvent {
  readonly id: string;
  readonly title: string;
  /** Cut to `SHOWN_NOTES` characters. */
  readonly notes: string;
  /** The length of the whole notes, when they are cut. */
  readonly notesLength?: number;
  /** For a timed event: when it starts and ends, in UTC, and the time
   * zone it was made in. */
  readonly start?: string;
  readonly end?: string;
  readonly timeZone?: string;
  /** For an all-day event: its first and last day. */
  readonly startDate?: string;
  readonly endDate?: string;
}

function shown(event: CalendarEvent): ShownEvent {
  const { id, title, time } = event;
  const notes = shownNotes(event.notes);
  return time.kind === "timed"
    ? {
        id,
        title,
        ...notes,
        start: new Date(time.start).toISOString(),
        end: new Date(time.end).toISOString(),
        timeZone: time.timeZone,
      }
    : { id, title, ...notes, startDate: time.startDate, endDate: time.endDate };
}

/** A result with as many of `events` as fit in a message, and whether
 * any were left out. */
function listed(events: readonly CalendarEvent[]): {
  events: ShownEvent[];
  more: boolean;
} {
  const { items, more } = fitted(events.map(shown));
  return { events: items, more };
}

const ID = {
  type: "string",
  format: "uuid",
  description: "The event's ID.",
} as const;
const TITLE = {
  type: "string",
  minLength: 1,
  maxLength: MAX_TITLE_LENGTH,
} as const;
const NOTES = { type: "string", maxLength: MAX_NOTES_LENGTH } as const;
const TIME_ZONE = {
  type: "string",
  maxLength: 64,
  description: "An IANA time zone, such as Asia/Taipei. UTC if left out.",
} as const;

/** The properties that say when an event is: `start` and `end`, or
 * `startDate` and `endDate`. */
const WHEN = {
  start: {
    type: "string",
    format: "date-time",
    description:
      "When a timed event starts, with its offset, such as 2026-12-30T12:00:00+08:00.",
  },
  end: {
    type: "string",
    format: "date-time",
    description:
      "When a timed event ends; one hour after its start if left out.",
  },
  timeZone: TIME_ZONE,
  startDate: {
    type: "string",
    format: "date",
    description: "The first day of an all-day event, such as 2026-12-30.",
  },
  endDate: {
    type: "string",
    format: "date",
    description: "The last day of an all-day event; its first if left out.",
  },
} as const;

const EVENTS_OUT: ObjectSchema = {
  type: "object",
  properties: {
    events: {
      type: "array",
      items: { type: "object", additionalProperties: true },
    },
    more: {
      type: "boolean",
      description:
        "Whether events were left out to keep the result short: ask for fewer days.",
    },
  },
  required: ["events", "more"],
};

const HOUR = 60 * 60 * 1000;

/** The time zone the arguments name, or else `fallback`. */
function zoneOf(
  args: Readonly<Record<string, unknown>>,
  fallback = "UTC",
): string {
  const zone = (args.timeZone as string | undefined) ?? fallback;
  if (!isTimeZone(zone)) {
    throw new ToolError(`there is no time zone ${zone}`);
  }
  return zone;
}

/** When an event is, from the arguments, or `undefined` if they say
 * nothing of it. For a timed event that is changed, `was`, what is left
 * out stays as it was: its time zone, its start, and with a new start
 * its length, so that "make it 1 pm" is one change, and the zone of an
 * event is never lost to UTC by leaving it out. */
function timeOf(
  args: Readonly<Record<string, unknown>>,
  was?: EventTime,
): EventTime | undefined {
  const { start, end, startDate, endDate, timeZone } = args as Record<
    string,
    string | undefined
  >;
  if (
    was?.kind === "timed" &&
    startDate === undefined &&
    endDate === undefined &&
    (start !== undefined || end !== undefined || timeZone !== undefined)
  ) {
    const from = start === undefined ? was.start : Date.parse(start);
    const to =
      end !== undefined
        ? Date.parse(end)
        : start !== undefined
          ? from + (was.end - was.start)
          : was.end;
    return {
      kind: "timed",
      start: from,
      end: to,
      timeZone: zoneOf(args, was.timeZone),
    };
  }
  const timed = start !== undefined || end !== undefined;
  const allDay = startDate !== undefined || endDate !== undefined;
  if (timed && allDay) {
    throw new ToolError(
      "give start and end, or startDate and endDate, not both",
    );
  }
  if (allDay) {
    if (startDate === undefined) {
      throw new ToolError("an all-day event needs its startDate");
    }
    return { kind: "allDay", startDate, endDate: endDate ?? startDate };
  }
  if (!timed) {
    return undefined;
  }
  if (start === undefined) {
    throw new ToolError("a timed event needs its start");
  }
  const from = Date.parse(start);
  const to = end === undefined ? from + HOUR : Date.parse(end);
  return { kind: "timed", start: from, end: to, timeZone: zoneOf(args) };
}

/** Runs `operation`, reporting the calendar's refusals to the agent. */
function reported<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof CalendarError) {
      throw new ToolError(error.message);
    }
    throw error;
  }
}

/** When an event is, as the user reads it where `region` says at
 * `now`: a day of another year says its year, so that an event a year
 * off, as an agent may make one, is seen. */
export function whenOf(
  time: EventTime,
  region: Region,
  now: number = Date.now(),
): string {
  const thisYear = dateAt(now, region.timeZone).year;
  const day = (date: CivilDate) =>
    formatDay(date, region, {
      weekday: "short",
      month: "short",
      day: "numeric",
      ...(date.year === thisYear ? {} : { year: "numeric" }),
    });
  if (time.kind === "allDay") {
    const [first, last] = [parseDate(time.startDate), parseDate(time.endDate)];
    if (first === undefined || last === undefined) {
      return `${time.startDate} – ${time.endDate}`;
    }
    return time.startDate === time.endDate
      ? `${day(first)}, all day`
      : `${day(first)} – ${day(last)}`;
  }
  const [start, end] = [
    civilAt(time.start, region.timeZone),
    civilAt(time.end, region.timeZone),
  ];
  const from = `${day(start.date)}, ${formatTime(start.time, region)}`;
  const sameDay = day(start.date) === day(end.date);
  return `${from} – ${sameDay ? "" : `${day(end.date)}, `}${formatTime(end.time, region)}`;
}

/** Whether two times are the same. */
function sameTime(a: EventTime, b: EventTime): boolean {
  return a.kind === "timed" && b.kind === "timed"
    ? a.start === b.start && a.end === b.end && a.timeZone === b.timeZone
    : a.kind === "allDay" &&
        b.kind === "allDay" &&
        a.startDate === b.startDate &&
        a.endDate === b.endDate;
}

/** An event at the same time as another, as a result names it. */
interface Overlap {
  readonly id: string;
  readonly title: string;
  readonly start?: string;
  readonly end?: string;
}

/** `result` with `overlaps`, the events at the same time, if any. */
function withOverlaps(
  result: ShownEvent,
  overlaps: readonly CalendarEvent[],
): ShownEvent & { overlaps?: Overlap[] } {
  if (overlaps.length === 0) {
    return result;
  }
  return {
    ...result,
    overlaps: overlaps.map((event) => {
      const { id, title, start, end } = shown(event);
      return { id, title, ...(start === undefined ? {} : { start, end }) };
    }),
  };
}

/** The line of a question that names the events at the same time, if
 * any, so that the user sees a clash before saying yes. */
function overlapLine(overlaps: readonly CalendarEvent[]): string[] {
  return overlaps.length === 0
    ? []
    : [`At the same time: ${overlaps.map((event) => event.title).join(", ")}`];
}

/** What the calendar's tools need beyond the calendar. */
export interface CalendarToolsOptions {
  /** Asks the user before a change; without it, changes are made at
   * once. */
  readonly confirm?: Confirm;
  /** Where the user is, for the days and times of a question. */
  readonly region?: () => Region;
  /** The time now, for the year of a question's days. */
  readonly now?: () => number;
}

/** An MCP server with the calendar's tools. */
export function calendarTools(
  calendar: Calendar,
  version: string,
  options: CalendarToolsOptions = {},
): McpServer {
  const region = options.region ?? (() => regionOf());
  const now = options.now ?? Date.now;
  const lines = (event: { title: string; time: EventTime }) => [
    event.title,
    whenOf(event.time, region(), now()),
  ];
  /** Asks `question`, and throws if the user declines `what`. */
  const confirmed = async (question: Question, what: string) => {
    if (options.confirm !== undefined && !(await options.confirm(question))) {
      throw new ToolError(`The user declined: ${what}`);
    }
  };
  return new McpServer({
    name: "calendar",
    version,
    instructions: [
      "The user's calendar. Times are ISO 8601; days are listed in the time zone given.",
      "Before you add an event, or move one to another time, list the events of its day: if one is at the same time, tell the user which, and ask whether to book over it before you call create_event or update_event.",
      "Change an event with one call of update_event that holds everything that changes, since the user is asked to confirm each call.",
    ].join(" "),
  })
    .tool(
      {
        name: "list_events",
        title: "List events",
        description:
          "The events on the days from `from` to `to`, all-day events first, then by when they start.",
        inputSchema: {
          type: "object",
          properties: {
            from: {
              type: "string",
              format: "date",
              description: "The first day.",
            },
            to: {
              type: "string",
              format: "date",
              description: "The last day, at most 366 days on.",
            },
            timeZone: TIME_ZONE,
          },
          required: ["from", "to"],
        },
        outputSchema: EVENTS_OUT,
        annotations: { readOnlyHint: true },
      },
      (args) => {
        const { from, to } = args as { from: string; to: string };
        const zone = zoneOf(args);
        return listed(reported(() => calendar.listDays(from, to, zone)));
      },
    )
    .tool(
      {
        name: "search_events",
        title: "Search events",
        description:
          "The events whose title or notes hold the text, ignoring case, the latest first.",
        inputSchema: {
          type: "object",
          properties: {
            text: { type: "string", minLength: 1, maxLength: 256 },
            limit: { type: "integer", minimum: 1, maximum: MAX_SEARCH_RESULTS },
          },
          required: ["text"],
        },
        outputSchema: EVENTS_OUT,
        annotations: { readOnlyHint: true },
      },
      (args) => {
        const { text, limit } = args as { text: string; limit?: number };
        return listed(calendar.search(text, limit));
      },
    )
    .tool(
      {
        name: "create_event",
        title: "Create an event",
        description:
          "Makes an event: a timed one with start and end, or an all-day one with startDate and endDate. The result lists in `overlaps` the timed events at the same time, if any.",
        inputSchema: {
          type: "object",
          properties: { title: TITLE, notes: NOTES, ...WHEN },
          required: ["title"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
        asksUser: true,
      },
      async (args) => {
        const { title, notes } = args as { title: string; notes?: string };
        const time = timeOf(args);
        if (time === undefined) {
          throw new ToolError("give start, or startDate");
        }
        const input = {
          title,
          time,
          ...(notes === undefined ? {} : { notes }),
        };
        reported(() => calendar.validate(input));
        const overlaps = calendar.overlapping(time);
        await confirmed(
          {
            title: "Add this event?",
            details: [...lines(input), ...overlapLine(overlaps)],
            confirm: "Add",
            destructive: false,
          },
          `add the event ${JSON.stringify(title)}`,
        );
        return withOverlaps(
          shown(reported(() => calendar.create(input))),
          overlaps,
        );
      },
    )
    .tool(
      {
        name: "update_event",
        title: "Change an event",
        description:
          "Changes an event's title, notes, or time in one call: what is left out stays. A new start keeps the event's length unless end is given, and its time zone stays unless timeZone is given. Nothing is asked of the user when nothing would change. The result lists in `overlaps` the timed events at the new time, if any.",
        inputSchema: {
          type: "object",
          properties: { id: ID, title: TITLE, notes: NOTES, ...WHEN },
          required: ["id"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
        },
        asksUser: true,
      },
      async (args) => {
        const { id, title, notes } = args as {
          id: string;
          title?: string;
          notes?: string;
        };
        const current = calendar.get(id);
        if (current === undefined) {
          throw new ToolError(`there is no event ${id}`);
        }
        const time = timeOf(args, current.time);
        const patch = {
          ...(title === undefined ? {} : { title }),
          ...(notes === undefined ? {} : { notes }),
          ...(time === undefined ? {} : { time }),
        };
        const changed = reported(() => calendar.patched(id, patch));
        const event = current;
        if (
          changed.title === event.title &&
          changed.notes === event.notes &&
          sameTime(changed.time, event.time)
        ) {
          // Asked again for what it is, the user would have to say yes
          // to nothing.
          return { unchanged: true, event: shown(event) };
        }
        const overlaps = calendar.overlapping(changed.time, id);
        const was = whenOf(event.time, region(), now());
        const when = whenOf(changed.time, region(), now());
        const details = [
          changed.title === event.title
            ? event.title
            : `${event.title} → ${changed.title}`,
          ...(was === when ? [when] : [was, `→ ${when}`]),
          ...(changed.notes === event.notes ? [] : ["New notes"]),
          ...(sameTime(changed.time, event.time) ? [] : overlapLine(overlaps)),
        ];
        await confirmed(
          {
            title: "Change this event?",
            details,
            confirm: "Save",
            destructive: false,
          },
          `change the event ${JSON.stringify(event.title)}`,
        );
        const updated = shown(reported(() => calendar.update(id, patch)));
        return sameTime(changed.time, event.time)
          ? updated
          : withOverlaps(updated, overlaps);
      },
    )
    .tool(
      {
        name: "delete_event",
        title: "Delete an event",
        description: "Deletes an event.",
        inputSchema: {
          type: "object",
          properties: { id: ID },
          required: ["id"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
        },
        asksUser: true,
      },
      async (args) => {
        const { id } = args as { id: string };
        const event = calendar.get(id);
        if (event === undefined) {
          throw new ToolError(`there is no event ${id}`);
        }
        await confirmed(
          {
            title: "Delete this event?",
            details: lines(event),
            confirm: "Delete",
            destructive: true,
          },
          `delete the event ${JSON.stringify(event.title)}`,
        );
        if (!calendar.delete(id)) {
          throw new ToolError(`there is no event ${id}`);
        }
        return { deleted: id };
      },
    );
}
