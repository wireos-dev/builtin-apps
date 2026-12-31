// The reminders' operations as MCP tools, for an AI agent that reaches
// the reminders through the system (WireOS's design decision 30). The
// arguments are checked against each tool's schema before its handler
// runs, and again by the reminders themselves. A tool that changes the
// reminders asks the user first, once its arguments are found valid.

import { McpServer, type ObjectSchema, ToolError } from "wireos/mcp";
import type { Confirm, Question } from "../../shared/src/confirm.ts";
import { type Region, regionOf } from "../../shared/src/region.ts";
import { fitted, shownNotes } from "../../shared/src/results.ts";
import { dueText } from "./due.ts";
import {
  type Due,
  MAX_NOTES_LENGTH,
  MAX_SEARCH_RESULTS,
  MAX_TITLE_LENGTH,
  type Reminder,
  ReminderError,
  type Reminders,
} from "./reminders.ts";

/** A reminder as the agent sees it: its times as ISO 8601 text. */
export interface ShownReminder {
  readonly id: string;
  readonly title: string;
  readonly notes: string;
  /** For a reminder due on a day: the day. */
  readonly dueDate?: string;
  /** For a reminder due at a time: when, in UTC, and the time zone it
   * was chosen in. */
  readonly dueAt?: string;
  readonly timeZone?: string;
  readonly alarm: boolean;
  /** When it was completed, in UTC, or null. */
  readonly completed: string | null;
  /** The length of the whole notes, when they are cut to `SHOWN_NOTES`
   * characters. */
  readonly notesLength?: number;
  readonly created: string;
  readonly updated: string;
}

function iso(time: number): string {
  return new Date(time).toISOString();
}

/** A result with as many of `found` as fit in a message, and whether
 * any were left out. */
function listed(found: readonly Reminder[]): {
  reminders: ShownReminder[];
  more: boolean;
} {
  const { items, more } = fitted(found.map(shown));
  return { reminders: items, more };
}

function shown(reminder: Reminder): ShownReminder {
  const { id, title, notes, due, alarm, completed, created, updated } =
    reminder;
  const when =
    due === null
      ? {}
      : due.kind === "date"
        ? { dueDate: due.date }
        : { dueAt: iso(due.at), timeZone: due.timeZone };
  return {
    id,
    title,
    ...shownNotes(notes),
    ...when,
    alarm,
    completed: completed === null ? null : iso(completed),
    created: iso(created),
    updated: iso(updated),
  };
}

const ID = {
  type: "string",
  format: "uuid",
  description: "The reminder's ID.",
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
const ALARM = {
  type: "boolean",
  description:
    "Whether an alert is shown when a reminder due at a time is due.",
} as const;

/** The properties that say when a reminder is due: `dueDate`, or
 * `dueAt` and `timeZone`. */
const WHEN = {
  dueDate: {
    type: "string",
    format: "date",
    description:
      "The day a reminder is due, wherever the user is, such as 2026-12-30.",
  },
  dueAt: {
    type: "string",
    format: "date-time",
    description:
      "When a reminder is due, with its offset, such as 2026-12-30T09:00:00+08:00.",
  },
  timeZone: {
    ...TIME_ZONE,
    description: `${TIME_ZONE.description} The time zone dueAt was chosen in.`,
  },
} as const;

const REMINDERS_OUT: ObjectSchema = {
  type: "object",
  properties: {
    reminders: {
      type: "array",
      items: { type: "object", additionalProperties: true },
    },
    more: {
      type: "boolean",
      description: "Whether reminders were left out to keep the result short.",
    },
  },
  required: ["reminders", "more"],
};

/** When a reminder is due, from the arguments, or `undefined` if they
 * say nothing of it. */
function dueOf(args: Readonly<Record<string, unknown>>): Due | undefined {
  const { dueDate, dueAt, timeZone } = args as Record<
    string,
    string | undefined
  >;
  if (dueDate !== undefined && dueAt !== undefined) {
    throw new ToolError("give dueDate or dueAt, not both");
  }
  if (dueDate !== undefined) {
    if (timeZone !== undefined) {
      throw new ToolError("a reminder due on a day has no timeZone");
    }
    return { kind: "date", date: dueDate };
  }
  if (dueAt !== undefined) {
    return { kind: "time", at: Date.parse(dueAt), timeZone: timeZone ?? "UTC" };
  }
  if (timeZone !== undefined) {
    throw new ToolError("a timeZone goes with dueAt");
  }
  return undefined;
}

/** Runs `operation`, reporting the reminders' refusals to the agent. */
function reported<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof ReminderError) {
      throw new ToolError(error.message);
    }
    throw error;
  }
}

/** What the reminders' tools need beyond the reminders. */
export interface RemindersToolsOptions {
  /** Asks the user before a change; without it, changes are made at
   * once. */
  readonly confirm?: Confirm;
  /** Where the user is, for the days and times of a question. */
  readonly region?: () => Region;
  /** The time now, for "Today" and "Tomorrow". */
  readonly now?: () => number;
}

/** An MCP server with the reminders' tools. */
export function remindersTools(
  reminders: Reminders,
  version: string,
  options: RemindersToolsOptions = {},
): McpServer {
  const region = options.region ?? (() => regionOf());
  const now = options.now ?? Date.now;
  /** When `due` is, as the screen shows it. */
  const when = (due: Due | null | undefined) =>
    due === null || due === undefined
      ? "No due date"
      : dueText(due, region(), now())[0];
  const lines = (reminder: { title: string; due?: Due | null }) => [
    reminder.title,
    when(reminder.due),
  ];
  /** Asks `question`, and throws if the user declines `what`. */
  const confirmed = async (question: Question, what: string) => {
    if (options.confirm !== undefined && !(await options.confirm(question))) {
      throw new ToolError(`The user declined: ${what}`);
    }
  };
  return new McpServer({
    name: "reminders",
    version,
    instructions: [
      "The user's reminders. Times are ISO 8601; a reminder is due on a day, at a time, or never.",
      "Make the reminders the user names. When the user asks for reminders without saying which, ask which they want, and offer a few to choose from, before you make any.",
    ].join(" "),
  })
    .tool(
      {
        name: "list_reminders",
        title: "List reminders",
        description:
          "The reminders not completed, by when they are due, those due on no day last; then the completed ones, the latest first, if includeCompleted.",
        inputSchema: {
          type: "object",
          properties: {
            includeCompleted: {
              type: "boolean",
              description: "Whether completed reminders are listed too.",
            },
            timeZone: {
              ...TIME_ZONE,
              description: `${TIME_ZONE.description} Where the user is: a reminder due on a day is due when the day starts there.`,
            },
          },
        },
        outputSchema: REMINDERS_OUT,
        annotations: { readOnlyHint: true },
      },
      (args) => {
        const { includeCompleted, timeZone } = args as {
          includeCompleted?: boolean;
          timeZone?: string;
        };
        return listed(
          reported(() =>
            reminders.list(includeCompleted === true, timeZone ?? "UTC"),
          ),
        );
      },
    )
    .tool(
      {
        name: "search_reminders",
        title: "Search reminders",
        description:
          "The reminders whose title or notes hold the text, ignoring case, the latest made first.",
        inputSchema: {
          type: "object",
          properties: {
            text: { type: "string", minLength: 1, maxLength: 256 },
            limit: { type: "integer", minimum: 1, maximum: MAX_SEARCH_RESULTS },
          },
          required: ["text"],
        },
        outputSchema: REMINDERS_OUT,
        annotations: { readOnlyHint: true },
      },
      (args) => {
        const { text, limit } = args as { text: string; limit?: number };
        return listed(reminders.search(text, limit));
      },
    )
    .tool(
      {
        name: "create_reminder",
        title: "Create a reminder",
        description:
          "Makes a reminder: due on a day with dueDate, at a time with dueAt, or never.",
        inputSchema: {
          type: "object",
          properties: { title: TITLE, notes: NOTES, ...WHEN, alarm: ALARM },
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
        const { title, notes, alarm } = args as {
          title: string;
          notes?: string;
          alarm?: boolean;
        };
        const due = dueOf(args);
        const input = {
          title,
          ...(notes === undefined ? {} : { notes }),
          ...(due === undefined ? {} : { due }),
          ...(alarm === undefined ? {} : { alarm }),
        };
        reported(() => reminders.validate(input));
        await confirmed(
          {
            title: "Add this reminder?",
            details: lines(input),
            confirm: "Add",
            destructive: false,
          },
          `add the reminder ${JSON.stringify(title)}`,
        );
        return shown(reported(() => reminders.create(input)));
      },
    )
    .tool(
      {
        name: "update_reminder",
        title: "Change a reminder",
        description:
          "Changes a reminder's title, notes, when it is due, or its alarm: what is left out stays. noDue makes it due never.",
        inputSchema: {
          type: "object",
          properties: {
            id: ID,
            title: TITLE,
            notes: NOTES,
            ...WHEN,
            noDue: {
              type: "boolean",
              description: "If true, the reminder is due on no day.",
            },
            alarm: ALARM,
          },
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
        const { id, title, notes, noDue, alarm } = args as {
          id: string;
          title?: string;
          notes?: string;
          noDue?: boolean;
          alarm?: boolean;
        };
        let due: Due | null | undefined = dueOf(args);
        if (noDue === true) {
          if (due !== undefined) {
            throw new ToolError("give noDue, or dueDate or dueAt, not both");
          }
          due = null;
        }
        const patch = {
          ...(title === undefined ? {} : { title }),
          ...(notes === undefined ? {} : { notes }),
          ...(due === undefined ? {} : { due }),
          ...(alarm === undefined ? {} : { alarm }),
        };
        const changed = reported(() => reminders.patched(id, patch));
        // The reminder is there, or patched would have thrown.
        const reminder = reminders.get(id) ?? changed;
        const was = when(reminder.due);
        const will = when(changed.due);
        const details = [
          changed.title === reminder.title
            ? reminder.title
            : `${reminder.title} → ${changed.title}`,
          ...(was === will ? [will] : [was, `→ ${will}`]),
          ...(changed.notes === reminder.notes ? [] : ["New notes"]),
          ...(changed.alarm === reminder.alarm
            ? []
            : [changed.alarm ? "Alarm on" : "Alarm off"]),
        ];
        await confirmed(
          {
            title: "Change this reminder?",
            details,
            confirm: "Save",
            destructive: false,
          },
          `change the reminder ${JSON.stringify(reminder.title)}`,
        );
        return shown(reported(() => reminders.update(id, patch)));
      },
    )
    .tool(
      {
        name: "complete_reminder",
        title: "Complete a reminder",
        description:
          "Marks a reminder completed, keeping when it was first completed, or not completed with completed false.",
        inputSchema: {
          type: "object",
          properties: {
            id: ID,
            completed: {
              type: "boolean",
              description: "Whether it is completed; true if left out.",
            },
          },
          required: ["id"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
        },
        asksUser: true,
      },
      async (args) => {
        const { id, completed } = args as { id: string; completed?: boolean };
        const reminder = reminders.get(id);
        if (reminder === undefined) {
          throw new ToolError(`there is no reminder ${id}`);
        }
        const done = completed !== false;
        await confirmed(
          {
            title: done
              ? "Complete this reminder?"
              : "Mark this reminder not completed?",
            details: lines(reminder),
            confirm: done ? "Complete" : "Mark Not Completed",
            destructive: false,
          },
          `${done ? "complete" : "reopen"} the reminder ${JSON.stringify(reminder.title)}`,
        );
        return shown(
          reported(() => reminders.complete(id, completed !== false)),
        );
      },
    )
    .tool(
      {
        name: "delete_reminder",
        title: "Delete a reminder",
        description: "Deletes a reminder.",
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
        const reminder = reminders.get(id);
        if (reminder === undefined) {
          throw new ToolError(`there is no reminder ${id}`);
        }
        await confirmed(
          {
            title: "Delete this reminder?",
            details: lines(reminder),
            confirm: "Delete",
            destructive: true,
          },
          `delete the reminder ${JSON.stringify(reminder.title)}`,
        );
        if (!reminders.delete(id)) {
          throw new ToolError(`there is no reminder ${id}`);
        }
        return { deleted: id };
      },
    );
}
