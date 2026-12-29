// The calendar's operations as MCP tools, for an AI agent that reaches
// the calendar through the system (WireOS's design decision 30). The
// arguments are checked against each tool's schema before its handler
// runs, and again by the calendar itself.

import { McpServer, type ObjectSchema, ToolError } from "wireos/mcp";
import { isTimeZone } from "../../shared/src/dates.ts";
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

function zoneOf(args: Readonly<Record<string, unknown>>): string {
  const zone = (args.timeZone as string | undefined) ?? "UTC";
  if (!isTimeZone(zone)) {
    throw new ToolError(`there is no time zone ${zone}`);
  }
  return zone;
}

/** When an event is, from the arguments, or `undefined` if they say
 * nothing of it. */
function timeOf(
  args: Readonly<Record<string, unknown>>,
): EventTime | undefined {
  const { start, end, startDate, endDate } = args as Record<
    string,
    string | undefined
  >;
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

/** An MCP server with the calendar's tools. */
export function calendarTools(calendar: Calendar, version: string): McpServer {
  return new McpServer({
    name: "calendar",
    version,
    instructions:
      "The user's calendar. Times are ISO 8601; days are listed in the time zone given.",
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
          "Makes an event: a timed one with start and end, or an all-day one with startDate and endDate.",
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
      },
      (args) => {
        const { title, notes } = args as { title: string; notes?: string };
        const time = timeOf(args);
        if (time === undefined) {
          throw new ToolError("give start, or startDate");
        }
        return shown(
          reported(() =>
            calendar.create({
              title,
              time,
              ...(notes === undefined ? {} : { notes }),
            }),
          ),
        );
      },
    )
    .tool(
      {
        name: "update_event",
        title: "Change an event",
        description:
          "Changes an event's title, notes, or time: what is left out stays.",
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
      },
      (args) => {
        const { id, title, notes } = args as {
          id: string;
          title?: string;
          notes?: string;
        };
        const time = timeOf(args);
        const patch = {
          ...(title === undefined ? {} : { title }),
          ...(notes === undefined ? {} : { notes }),
          ...(time === undefined ? {} : { time }),
        };
        return shown(reported(() => calendar.update(id, patch)));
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
      },
      (args) => {
        const { id } = args as { id: string };
        if (!calendar.delete(id)) {
          throw new ToolError(`there is no event ${id}`);
        }
        return { deleted: id };
      },
    );
}
