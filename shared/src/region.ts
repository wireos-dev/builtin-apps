// Where the user is, as the display says, and days and times written
// for them.

import type { CivilDate, CivilTime } from "./dates.ts";
import { isTimeZone } from "./dates.ts";

/** What the display says of where the user is: the `region` of its
 * capabilities. */
export interface RegionInput {
  readonly timeZone?: string;
  readonly locale?: string;
  readonly firstDayOfWeek?: number;
  readonly hourCycle?: 12 | 24;
}

/** Where the user is, with what the display did not say filled in. */
export interface Region {
  readonly timeZone: string;
  readonly locale: string;
  /** 1 for Monday to 7 for Sunday. */
  readonly firstDayOfWeek: number;
  readonly hour12: boolean;
}

const FALLBACK_LOCALE = "en-US";

function knownLocale(locale: string | undefined): string {
  if (locale === undefined) {
    return FALLBACK_LOCALE;
  }
  try {
    return new Intl.DateTimeFormat(locale).resolvedOptions().locale;
  } catch {
    return FALLBACK_LOCALE;
  }
}

/** The first day of the week where `locale` is spoken, if the runtime
 * knows it. */
function firstDayIn(locale: string): number | undefined {
  try {
    const info = new Intl.Locale(locale) as unknown as {
      getWeekInfo?: () => { firstDay?: number };
      weekInfo?: { firstDay?: number };
    };
    return (info.getWeekInfo?.() ?? info.weekInfo)?.firstDay;
  } catch {
    return undefined;
  }
}

/** `input` with what it leaves out as it is in the US, in UTC. */
export function regionOf(input: RegionInput = {}): Region {
  const locale = knownLocale(input.locale);
  const timeZone =
    input.timeZone !== undefined && isTimeZone(input.timeZone)
      ? input.timeZone
      : "UTC";
  const day = input.firstDayOfWeek ?? firstDayIn(locale) ?? 7;
  const hour12 =
    input.hourCycle === undefined
      ? new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions()
          .hour12 === true
      : input.hourCycle === 12;
  return {
    timeZone,
    locale,
    firstDayOfWeek: day >= 1 && day <= 7 ? day : 7,
    hour12,
  };
}

const formats = new Map<string, Intl.DateTimeFormat>();

function format(
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${locale} ${JSON.stringify(options)}`;
  let found = formats.get(key);
  if (found === undefined) {
    found = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
    formats.set(key, found);
  }
  return found;
}

/** `date` as people write it where the user is, with the fields of
 * `options`, such as `{ month: "long", year: "numeric" }`. */
export function formatDay(
  date: CivilDate,
  region: Region,
  options: Intl.DateTimeFormatOptions,
): string {
  // At noon in UTC, which it is formatted in: any hour of the day would
  // do.
  const instant = Date.UTC(date.year, date.month - 1, date.day, 12);
  return format(region.locale, options).format(instant);
}

/** `time` as the user's clock shows it. */
export function formatTime(time: CivilTime, region: Region): string {
  // Any day does: only the hour and the minute are shown.
  const instant = Date.UTC(2000, 0, 1, time.hour, time.minute);
  return format(region.locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: region.hour12 ? "h12" : "h23",
  }).format(instant);
}

/** The short names of the days of the week, from the first. */
export function weekdayNames(region: Region): string[] {
  // 2024-01-01 was a Monday.
  return Array.from({ length: 7 }, (_, index) => {
    const day = ((region.firstDayOfWeek - 1 + index) % 7) + 1;
    return formatDay({ year: 2024, month: 1, day }, region, {
      weekday: "short",
    });
  });
}
