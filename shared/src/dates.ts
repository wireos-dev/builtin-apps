// Days and times of day as people read them, in a time zone of the
// IANA database, and the instants they are. No viewwire here: what an
// app's domain uses, which an MCP server will use too.

/** A day of the proleptic Gregorian calendar, as `YYYY-MM-DD`. */
export type DateString = string;

/** A day: `month` from 1 to 12. */
export interface CivilDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** A time of day, on the 24-hour clock. */
export interface CivilTime {
  readonly hour: number;
  readonly minute: number;
}

/** The minutes of a day, and its milliseconds, in UTC, which has no
 * leap seconds in JavaScript's time. */
export const MINUTES_PER_DAY = 24 * 60;
const DAY_MS = MINUTES_PER_DAY * 60_000;

/** The date `text` names, if it is a real day as `YYYY-MM-DD`. */
export function parseDate(text: string): CivilDate | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match === null) {
    return undefined;
  }
  const [year, month, day] = [match[1], match[2], match[3]].map(Number) as [
    number,
    number,
    number,
  ];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return undefined;
  }
  return { year, month, day };
}

/** `date` as `YYYY-MM-DD`. */
export function formatDate(date: CivilDate): DateString {
  const pad = (value: number, width: number) =>
    String(value).padStart(width, "0");
  return `${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`;
}

/** The milliseconds since the epoch of `day` of `monthIndex`, from 0,
 * of `year`, which may be past the month's end. Unlike `Date.UTC`, which
 * reads the years 0 to 99 as 1900 to 1999, every year is itself. */
function utcDay(year: number, monthIndex: number, day: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, monthIndex, day);
  return date.getTime();
}

/** How many days `month` of `year` has. */
export function daysInMonth(year: number, month: number): number {
  return new Date(utcDay(year, month, 0)).getUTCDate();
}

/** The days since 1970-01-01 of `date`. */
function epochDay(date: CivilDate): number {
  return utcDay(date.year, date.month - 1, date.day) / DAY_MS;
}

function fromEpochDay(days: number): CivilDate {
  const date = new Date(days * DAY_MS);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

/** The day `days` after `date`, or before it if negative. */
export function addDays(date: CivilDate, days: number): CivilDate {
  return fromEpochDay(epochDay(date) + days);
}

/** The same day `months` later, or the month's last if it has fewer. */
export function addMonths(date: CivilDate, months: number): CivilDate {
  const index = date.year * 12 + (date.month - 1) + months;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  return { year, month, day: Math.min(date.day, daysInMonth(year, month)) };
}

/** How many days `b` is after `a`. */
export function daysBetween(a: CivilDate, b: CivilDate): number {
  return epochDay(b) - epochDay(a);
}

/** The day of the week of `date`, as ISO 8601 numbers it: 1 for Monday
 * to 7 for Sunday, as the capabilities' first day of the week is. */
export function weekday(date: CivilDate): number {
  // 1970-01-01 was a Thursday.
  return ((((epochDay(date) + 3) % 7) + 7) % 7) + 1;
}

/** The first day of the week that holds `date`, when weeks start on
 * `firstDay`, 1 for Monday to 7 for Sunday. */
export function startOfWeek(date: CivilDate, firstDay: number): CivilDate {
  return addDays(date, -((weekday(date) - firstDay + 7) % 7));
}

export function sameDate(a: CivilDate, b: CivilDate): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/** What a clock in a time zone shows at an instant. */
export interface CivilDateTime {
  readonly date: CivilDate;
  readonly time: CivilTime;
}

const formats = new Map<string, Intl.DateTimeFormat>();

function formatIn(zone: string): Intl.DateTimeFormat {
  let format = formats.get(zone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formats.set(zone, format);
  }
  return format;
}

/** The longest time zone's name that is looked up: picked at twice the
 * longest name in the IANA time zone database, 32 characters, so that a
 * long string is refused before the runtime parses it. */
const MAX_TIME_ZONE_LENGTH = 64;

/** Whether `zone` is a time zone the runtime knows, as
 * `Asia/Taipei` or `UTC`. */
export function isTimeZone(zone: string): boolean {
  if (zone === "" || zone.length > MAX_TIME_ZONE_LENGTH) {
    return false;
  }
  try {
    formatIn(zone);
    return true;
  } catch {
    return false;
  }
}

/** The milliseconds `zone` is ahead of UTC at `instant`, to the
 * second. */
function offsetAt(instant: number, zone: string): number {
  const parts: Record<string, string> = {};
  for (const part of formatIn(zone).formatToParts(new Date(instant))) {
    parts[part.type] = part.value;
  }
  // Days before the year 100 are not a calendar's: Date.UTC would read
  // their years as 1900 and on.
  const shown = Date.UTC(
    Number(parts["year"]),
    Number(parts["month"]) - 1,
    Number(parts["day"]),
    Number(parts["hour"]),
    Number(parts["minute"]),
    Number(parts["second"]),
  );
  return shown - (instant - (((instant % 1000) + 1000) % 1000));
}

/** What a clock in `zone` shows at `instant`, in milliseconds since the
 * Unix epoch. */
export function civilAt(instant: number, zone: string): CivilDateTime {
  const shown = new Date(instant + offsetAt(instant, zone));
  return {
    date: {
      year: shown.getUTCFullYear(),
      month: shown.getUTCMonth() + 1,
      day: shown.getUTCDate(),
    },
    time: { hour: shown.getUTCHours(), minute: shown.getUTCMinutes() },
  };
}

/** The day it is in `zone` at `instant`. */
export function dateAt(instant: number, zone: string): CivilDate {
  return civilAt(instant, zone).date;
}

/**
 * The instant at which a clock in `zone` shows `time` on `date`. A time
 * that a change to daylight saving time skips is moved later by the
 * change, as 02:30 becomes 03:30; a time that a change back shows twice
 * is the first of the two.
 */
export function instantOf(
  date: CivilDate,
  time: CivilTime,
  zone: string,
): number {
  const local =
    epochDay(date) * DAY_MS + (time.hour * 60 + time.minute) * 60_000;
  const before = offsetAt(local - DAY_MS, zone);
  const offsets = new Set([
    before,
    offsetAt(local, zone),
    offsetAt(local + DAY_MS, zone),
  ]);
  const shown = [...offsets]
    .map((offset) => local - offset)
    .filter((instant) => local - offsetAt(instant, zone) === instant);
  return shown.length > 0 ? Math.min(...shown) : local - before;
}

/** The instant `date` starts in `zone`. */
export function startOfDay(date: CivilDate, zone: string): number {
  return instantOf(date, { hour: 0, minute: 0 }, zone);
}
