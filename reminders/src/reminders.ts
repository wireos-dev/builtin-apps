// The reminders and what can be done with them, apart from how they are
// shown: no viewwire here. Every operation takes and returns plain
// values that JSON can carry, so that an MCP server can offer them as
// they are.

import {
  type DateString,
  isTimeZone,
  parseDate,
  startOfDay,
} from "../../shared/src/dates.ts";

/** When a reminder is due: on a day, wherever the user is, or at an
 * instant, chosen in a time zone. */
export type Due =
  | { readonly kind: "date"; readonly date: DateString }
  | {
      readonly kind: "time";
      /** Milliseconds since the Unix epoch. */
      readonly at: number;
      readonly timeZone: string;
    };

export interface Reminder {
  /** A UUID, which never changes. */
  readonly id: string;
  readonly title: string;
  readonly notes: string;
  readonly due: Due | null;
  /** Whether an alert is shown when a reminder due at a time is due. */
  readonly alarm: boolean;
  /** When it was completed, or null. */
  readonly completed: number | null;
  readonly created: number;
  readonly updated: number;
}

export interface NewReminder {
  readonly title: string;
  readonly notes?: string;
  readonly due?: Due | null;
  readonly alarm?: boolean;
}

/** What changes: what is left out stays. */
export interface ReminderPatch {
  readonly title?: string;
  readonly notes?: string;
  readonly due?: Due | null;
  readonly alarm?: boolean;
}

export interface ReminderChange {
  readonly kind: "created" | "updated" | "deleted";
  readonly id: string;
}

/** Where the reminders are kept. */
export interface ReminderStore {
  get(id: string): Reminder | undefined;
  put(reminder: Reminder): void;
  delete(id: string): boolean;
  all(): Reminder[];
  /** The reminders not completed, with an alarm, due at a time in
   * `(after, until]`. */
  alarms(after: number, until: number): Reminder[];
  search(text: string, limit: number): Reminder[];
}

export class ReminderError extends Error {
  constructor(
    readonly code: "invalid" | "notFound",
    message: string,
  ) {
    super(message);
  }
}

export const MAX_TITLE_LENGTH = 1024;
export const MAX_NOTES_LENGTH = 65_536;
export const MAX_SEARCH_RESULTS = 200;

export interface RemindersOptions {
  readonly now?: () => number;
  readonly newId?: () => string;
}

/** The reminders, and the operations on them. */
export class Reminders {
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly listeners = new Set<(change: ReminderChange) => void>();

  constructor(
    private readonly store: ReminderStore,
    options: RemindersOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? (() => crypto.randomUUID());
  }

  onChange(listener: (change: ReminderChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get(id: string): Reminder | undefined {
    return this.store.get(id);
  }

  /** Throws the `ReminderError` that `create` would for `input`, and
   * changes nothing. */
  validate(input: NewReminder): void {
    checkText(input.title, MAX_TITLE_LENGTH, "a title");
    checkText(input.notes ?? "", MAX_NOTES_LENGTH, "notes");
    checkDue(input.due ?? null);
  }

  create(input: NewReminder): Reminder {
    const now = this.now();
    const reminder: Reminder = {
      id: this.newId(),
      title: checkText(input.title, MAX_TITLE_LENGTH, "a title"),
      notes: checkText(input.notes ?? "", MAX_NOTES_LENGTH, "notes"),
      due: checkDue(input.due ?? null),
      alarm: input.alarm === true,
      completed: null,
      created: now,
      updated: now,
    };
    this.store.put(reminder);
    this.changed("created", reminder.id);
    return reminder;
  }

  /** The reminder `id` as `update` would leave it, without changing
   * it; throws the `ReminderError` that `update` would. */
  patched(id: string, patch: ReminderPatch): Reminder {
    const reminder = this.found(id);
    return {
      ...reminder,
      title:
        patch.title === undefined
          ? reminder.title
          : checkText(patch.title, MAX_TITLE_LENGTH, "a title"),
      notes:
        patch.notes === undefined
          ? reminder.notes
          : checkText(patch.notes, MAX_NOTES_LENGTH, "notes"),
      due: patch.due === undefined ? reminder.due : checkDue(patch.due),
      alarm: patch.alarm === undefined ? reminder.alarm : patch.alarm === true,
      updated: this.now(),
    };
  }

  update(id: string, patch: ReminderPatch): Reminder {
    const updated = this.patched(id, patch);
    this.store.put(updated);
    this.changed("updated", id);
    return updated;
  }

  /** Marks the reminder completed now, or not completed. */
  complete(id: string, completed = true): Reminder {
    const reminder = this.found(id);
    const now = this.now();
    const updated: Reminder = {
      ...reminder,
      completed: completed ? (reminder.completed ?? now) : null,
      updated: now,
    };
    this.store.put(updated);
    this.changed("updated", id);
    return updated;
  }

  delete(id: string): boolean {
    const deleted = this.store.delete(id);
    if (deleted) {
      this.changed("deleted", id);
    }
    return deleted;
  }

  /**
   * The reminders, those not completed first: by when they are due, the
   * ones without a day last, then by when they were made. Completed ones
   * follow, the latest first, if `includeCompleted`. A reminder due on
   * a day is due when that day starts in `timeZone`, where the user is.
   */
  list(includeCompleted = false, timeZone = "UTC"): Reminder[] {
    if (!isTimeZone(timeZone)) {
      throw new ReminderError("invalid", `no time zone ${timeZone}`);
    }
    const dueKey = (reminder: Reminder) => dueAt(reminder, timeZone);
    const all = this.store.all();
    const open = all.filter((reminder) => reminder.completed === null);
    const done = all
      .filter((reminder) => reminder.completed !== null)
      .sort((a, b) => (b.completed ?? 0) - (a.completed ?? 0));
    open.sort(
      (a, b) =>
        dueKey(a) - dueKey(b) ||
        a.created - b.created ||
        a.id.localeCompare(b.id),
    );
    return includeCompleted ? [...open, ...done] : open;
  }

  /** The reminders whose alarm goes off in `(after, until]`, in
   * order. */
  alarms(after: number, until: number): Reminder[] {
    return this.store
      .alarms(after, until)
      .sort((a, b) => dueAt(a, "UTC") - dueAt(b, "UTC"));
  }

  search(text: string, limit = 50): Reminder[] {
    const query = text.trim();
    if (query === "") {
      return [];
    }
    return this.store.search(
      query,
      Math.min(Math.max(limit, 1), MAX_SEARCH_RESULTS),
    );
  }

  private found(id: string): Reminder {
    const reminder = this.store.get(id);
    if (reminder === undefined) {
      throw new ReminderError("notFound", `there is no reminder ${id}`);
    }
    return reminder;
  }

  private changed(kind: ReminderChange["kind"], id: string): void {
    for (const listener of [...this.listeners]) {
      listener({ kind, id });
    }
  }
}

/** When a reminder is due, for sorting: a day as when it starts in
 * `timeZone`. */
function dueAt(reminder: Reminder, timeZone: string): number {
  const { due } = reminder;
  if (due === null) {
    return Number.MAX_SAFE_INTEGER;
  }
  if (due.kind === "time") {
    return due.at;
  }
  // Every day was checked when it was stored.
  const date = parseDate(due.date) ?? { year: 1970, month: 1, day: 1 };
  return startOfDay(date, timeZone);
}

function checkText(text: unknown, max: number, what: string): string {
  if (typeof text !== "string" || text.length > max) {
    throw new ReminderError(
      "invalid",
      `${what} is text of at most ${max} characters`,
    );
  }
  return text;
}

function checkDue(due: Due | null): Due | null {
  if (due === null) {
    return null;
  }
  if (due?.kind === "date") {
    if (typeof due.date !== "string" || parseDate(due.date) === undefined) {
      throw new ReminderError("invalid", "a day is YYYY-MM-DD");
    }
    return { kind: "date", date: due.date };
  }
  if (due?.kind === "time") {
    if (!Number.isSafeInteger(due.at)) {
      throw new ReminderError("invalid", "a time is whole milliseconds");
    }
    if (typeof due.timeZone !== "string" || !isTimeZone(due.timeZone)) {
      throw new ReminderError(
        "invalid",
        `no time zone ${String(due.timeZone)}`,
      );
    }
    return { kind: "time", at: due.at, timeZone: due.timeZone };
  }
  throw new ReminderError("invalid", "a reminder is due on a day or at a time");
}
