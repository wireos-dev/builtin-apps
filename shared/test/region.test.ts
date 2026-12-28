import { expect, test } from "bun:test";
import {
  formatDay,
  formatTime,
  regionOf,
  weekdayNames,
} from "../src/region.ts";

test("what the display does not say is filled in", () => {
  expect(regionOf({})).toEqual({
    timeZone: "UTC",
    locale: "en-US",
    firstDayOfWeek: 7,
    hour12: true,
  });
  const taipei = regionOf({
    timeZone: "Asia/Taipei",
    locale: "zh-TW",
    firstDayOfWeek: 7,
    hourCycle: 24,
  });
  expect(taipei.hour12).toBe(false);
  expect(regionOf({ timeZone: "Nowhere/Else" }).timeZone).toBe("UTC");
  expect(regionOf({ locale: "!!" }).locale).toBe("en-US");
});

test("days and times are written as the user reads them", () => {
  const us = regionOf({ locale: "en-US", hourCycle: 12 });
  const day = { year: 2026, month: 12, day: 29 };
  expect(formatDay(day, us, { month: "long", year: "numeric" })).toBe(
    "December 2026",
  );
  // ICU puts a space of its choosing before PM.
  expect(formatTime({ hour: 13, minute: 5 }, us)).toMatch(/^1:05\sPM$/);
  const uk = regionOf({ locale: "en-GB", hourCycle: 24, firstDayOfWeek: 1 });
  expect(formatTime({ hour: 13, minute: 5 }, uk)).toBe("13:05");
  expect(weekdayNames(uk)[0]).toBe("Mon");
  expect(weekdayNames(us)[0]).toBe("Sun");
});
