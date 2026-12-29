// The calendar's settings, which ../settings.json declares to the
// system: their defaults here are the declaration's, as a test sees.

import type { RegionInput } from "../../shared/src/region.ts";

/** Each setting, with its default. */
export const CALENDAR_SETTINGS: {
  firstDayOfWeek: string;
  hourCycle: string;
  eventMinutes: number;
} = {
  firstDayOfWeek: "region",
  hourCycle: "region",
  eventMinutes: 60,
};

export type CalendarSettings = typeof CALENDAR_SETTINGS;

/** The days the first day of the week can be, 1 for Monday to 7 for
 * Sunday. */
const DAYS: ReadonlyMap<string, number> = new Map([
  ["monday", 1],
  ["saturday", 6],
  ["sunday", 7],
]);

/** What the display says of where the user is, `input`, with what the
 * user set in place of what the region says. */
export function withSettings(
  input: RegionInput,
  settings: Pick<CalendarSettings, "firstDayOfWeek" | "hourCycle">,
): RegionInput {
  const day = DAYS.get(settings.firstDayOfWeek);
  const hours =
    settings.hourCycle === "12"
      ? 12
      : settings.hourCycle === "24"
        ? 24
        : undefined;
  return {
    ...input,
    ...(day === undefined ? {} : { firstDayOfWeek: day }),
    ...(hours === undefined ? {} : { hourCycle: hours }),
  };
}
