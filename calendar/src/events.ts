// The calendar's events and what can be done with them, apart from how
// they are shown: no viewwire here. Every operation takes and returns
// plain values that JSON can carry, so that an MCP server can offer
// them as they are.

import {
  type DateString,
  addDays,
  dateAt,
  formatDate,
  isTimeZone,
  parseDate,
  startOfDay,
} from "../../shared/src/dates.ts";

/** When an event is: from one instant to another, shown in the time
 * zone it was made in, or on whole days, wherever the user is. */
export type EventTime =
  | {
      readonly kind: "timed";
      /** Milliseconds since the Unix epoch. */
      readonly start: number;
      /** Not before `start`. */
      readonly end: number;
      /** The IANA time zone the times were chosen in. */
      readonly timeZone: string;
    }
  | {
      readonly kind: "allDay";
      readonly startDate: DateString;
      /** The last day, not before `startDate`. */
      readonly endDate: DateString;
    };

export interface CalendarEvent {
  /** A UUID, which never changes. */
  readonly id: string;
  readonly title: string;
  readonly notes: string;
  readonly time: EventTime;
  /** When it was made and last changed, in milliseconds since the Unix
   * epoch. */
  readonly created: number;
  readonly updated: number;
}

/** What an event is made with. */
export interface NewEvent {
  readonly title: string;
  readonly notes?: string;
  readonly time: EventTime;
}

/** What changes in an event: what is left out stays. */
export interface EventPatch {
  readonly title?: string;
  readonly notes?: string;
  readonly time?: EventTime;
}

/** How the events changed. */
export interface EventChange {
  readonly kind: "created" | "updated" | "deleted";
  readonly id: string;
}

/** Where the events are kept. */
export interface EventStore {
  get(id: string): CalendarEvent | undefined;
  /** Adds the event, or replaces the one with its ID. */
  put(event: CalendarEvent): void;
  /** Whether there was an event with `id`. */
  delete(id: string): boolean;
  /** The timed events that overlap `[start, end)`, an event of no length
   * at `start` included, and the all-day events on any day from
   * `startDate` to `endDate`. */
  overlapping(range: StoreRange): CalendarEvent[];
  /** The events whose title or notes hold `text`, ignoring case, the
   * latest first, at most `limit`. */
  search(text: string, limit: number): CalendarEvent[];
}

export interface StoreRange {
  readonly start: number;
  readonly end: number;
  readonly startDate: DateString;
  readonly endDate: DateString;
}

/** Why an operation failed. */
export class CalendarError extends Error {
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
/** The most days `listDays` covers at once. */
export const MAX_LISTED_DAYS = 366;

/** What the calendar needs from outside. */
export interface CalendarOptions {
  /** The time now, in milliseconds since the Unix epoch. */
  readonly now?: () => number;
  /** A new ID. */
  readonly newId?: () => string;
}

/** The calendar: its events, and the operations on them. */
export class Calendar {
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly listeners = new Set<(change: EventChange) => void>();

  constructor(
    private readonly store: EventStore,
    options: CalendarOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? (() => crypto.randomUUID());
  }

  /** Has `listener` called after each change; returns what stops it. */
  onChange(listener: (change: EventChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get(id: string): CalendarEvent | undefined {
    return this.store.get(id);
  }

  /** Throws the `CalendarError` that `create` would for `input`, and
   * changes nothing. */
  validate(input: NewEvent): void {
    checkTitle(input.title);
    checkNotes(input.notes ?? "");
    checkTime(input.time);
  }

  create(input: NewEvent): CalendarEvent {
    const now = this.now();
    const event: CalendarEvent = {
      id: this.newId(),
      title: checkTitle(input.title),
      notes: checkNotes(input.notes ?? ""),
      time: checkTime(input.time),
      created: now,
      updated: now,
    };
    this.store.put(event);
    this.changed("created", event.id);
    return event;
  }

  /** The event `id` as `update` would leave it, without changing it;
   * throws the `CalendarError` that `update` would. */
  patched(id: string, patch: EventPatch): CalendarEvent {
    const event = this.store.get(id);
    if (event === undefined) {
      throw new CalendarError("notFound", `there is no event ${id}`);
    }
    return {
      ...event,
      title: patch.title === undefined ? event.title : checkTitle(patch.title),
      notes: patch.notes === undefined ? event.notes : checkNotes(patch.notes),
      time: patch.time === undefined ? event.time : checkTime(patch.time),
      updated: this.now(),
    };
  }

  update(id: string, patch: EventPatch): CalendarEvent {
    const updated = this.patched(id, patch);
    this.store.put(updated);
    this.changed("updated", id);
    return updated;
  }

  /** Whether there was an event with `id` to delete. */
  delete(id: string): boolean {
    const deleted = this.store.delete(id);
    if (deleted) {
      this.changed("deleted", id);
    }
    return deleted;
  }

  /**
   * The events on any day from `from` to `to` in `timeZone`, the all-day
   * events first, then by when they start.
   */
  listDays(
    from: DateString,
    to: DateString,
    timeZone: string,
  ): CalendarEvent[] {
    const [first, last] = [parseDate(from), parseDate(to)];
    if (first === undefined || last === undefined || to < from) {
      throw new CalendarError("invalid", `no days from ${from} to ${to}`);
    }
    if (!isTimeZone(timeZone)) {
      throw new CalendarError("invalid", `no time zone ${timeZone}`);
    }
    const end = startOfDay(addDays(last, 1), timeZone);
    if (end - startOfDay(first, timeZone) > MAX_LISTED_DAYS * 90_000_000) {
      throw new CalendarError("invalid", "too many days");
    }
    return this.store
      .overlapping({
        start: startOfDay(first, timeZone),
        end,
        startDate: from,
        endDate: to,
      })
      .sort(byTime);
  }

  /** The timed events, other than `except`, that overlap `time`, a
   * timed event's, by when they start: none for an all-day event, which
   * takes no hour of the day. An event that ends as another starts does
   * not overlap it. */
  overlapping(time: EventTime, except?: string): CalendarEvent[] {
    if (time.kind !== "timed") {
      return [];
    }
    const day = (instant: number) => formatDate(dateAt(instant, time.timeZone));
    return this.store
      .overlapping({
        start: time.start,
        end: time.end,
        startDate: day(time.start),
        endDate: day(time.end),
      })
      .filter(
        (event) =>
          event.id !== except &&
          event.time.kind === "timed" &&
          event.time.start < time.end &&
          event.time.end > time.start,
      )
      .sort(byTime);
  }

  /** The events whose title or notes hold `text`, the latest first. */
  search(text: string, limit = 50): CalendarEvent[] {
    const query = text.trim();
    if (query === "") {
      return [];
    }
    return this.store.search(
      query,
      Math.min(Math.max(limit, 1), MAX_SEARCH_RESULTS),
    );
  }

  private changed(kind: EventChange["kind"], id: string): void {
    for (const listener of [...this.listeners]) {
      listener({ kind, id });
    }
  }
}

/** All-day events first, then by when they start, then by title. */
export function byTime(a: CalendarEvent, b: CalendarEvent): number {
  const key = (event: CalendarEvent) =>
    event.time.kind === "allDay" ? -Infinity : event.time.start;
  const allDay = (event: CalendarEvent) =>
    event.time.kind === "allDay" ? event.time.startDate : "";
  return (
    key(a) - key(b) ||
    allDay(a).localeCompare(allDay(b)) ||
    a.title.localeCompare(b.title) ||
    a.id.localeCompare(b.id)
  );
}

function checkTitle(title: unknown): string {
  if (typeof title !== "string" || title.length > MAX_TITLE_LENGTH) {
    throw new CalendarError(
      "invalid",
      `a title is text of at most ${MAX_TITLE_LENGTH} characters`,
    );
  }
  return title;
}

function checkNotes(notes: unknown): string {
  if (typeof notes !== "string" || notes.length > MAX_NOTES_LENGTH) {
    throw new CalendarError(
      "invalid",
      `notes are text of at most ${MAX_NOTES_LENGTH} characters`,
    );
  }
  return notes;
}

function checkTime(time: EventTime): EventTime {
  if (time?.kind === "timed") {
    const { start, end, timeZone } = time;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      throw new CalendarError("invalid", "times are whole milliseconds");
    }
    if (end < start) {
      throw new CalendarError("invalid", "an event ends after it starts");
    }
    if (typeof timeZone !== "string" || !isTimeZone(timeZone)) {
      throw new CalendarError("invalid", `no time zone ${String(timeZone)}`);
    }
    return { kind: "timed", start, end, timeZone };
  }
  if (time?.kind === "allDay") {
    const { startDate, endDate } = time;
    const valid = (date: unknown) =>
      typeof date === "string" && parseDate(date) !== undefined;
    if (!valid(startDate) || !valid(endDate)) {
      throw new CalendarError("invalid", "days are YYYY-MM-DD");
    }
    if (endDate < startDate) {
      throw new CalendarError("invalid", "an event ends after it starts");
    }
    return { kind: "allDay", startDate, endDate };
  }
  throw new CalendarError("invalid", "an event is timed or all-day");
}
