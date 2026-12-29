// When a reminder is due, as the user reads it: on the list, and in the
// question asked before an AI agent changes a reminder.

import {
  type CivilDate,
  addDays,
  civilAt,
  dateAt,
  daysBetween,
  parseDate,
  sameDate,
} from "../../shared/src/dates.ts";
import { type Region, formatDay, formatTime } from "../../shared/src/region.ts";
import type { Due } from "./reminders.ts";

/** When `due` is, where `region` says the user is at `now`, and
 * whether it is past: "Today", "Tomorrow", or the day, and the time. */
export function dueText(
  due: Due,
  region: Region,
  now: number,
): [text: string, past: boolean] {
  const today = dateAt(now, region.timeZone);
  const day = (date: CivilDate) => {
    if (sameDate(date, today)) {
      return "Today";
    }
    if (sameDate(date, addDays(today, 1))) {
      return "Tomorrow";
    }
    // A day of another year says its year, so that a reminder a year
    // off, as an agent may make one, is seen.
    return formatDay(date, region, {
      weekday: "short",
      month: "short",
      day: "numeric",
      ...(date.year === today.year ? {} : { year: "numeric" }),
    });
  };
  if (due.kind === "date") {
    const date = parseDate(due.date) ?? today;
    return [day(date), daysBetween(today, date) < 0];
  }
  const at = civilAt(due.at, region.timeZone);
  return [`${day(at.date)}, ${formatTime(at.time, region)}`, due.at < now];
}
