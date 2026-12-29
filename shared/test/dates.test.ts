import { expect, test } from "bun:test";
import {
  addDays,
  addMonths,
  civilAt,
  dateAt,
  daysBetween,
  formatDate,
  instantOf,
  isTimeZone,
  parseDate,
  sameDate,
  startOfDay,
  startOfWeek,
  weekday,
} from "../src/dates.ts";

const d = (text: string) => {
  const date = parseDate(text);
  if (date === undefined) {
    throw new Error(text);
  }
  return date;
};

test("dates are read and written as YYYY-MM-DD", () => {
  expect(formatDate(d("2026-02-28"))).toBe("2026-02-28");
  expect(parseDate("2026-02-29")).toBeUndefined();
  expect(parseDate("2028-02-29")).toEqual({ year: 2028, month: 2, day: 29 });
  expect(parseDate("2026-13-01")).toBeUndefined();
  expect(parseDate("26-1-1")).toBeUndefined();
});

test("days and months are counted on the calendar", () => {
  expect(formatDate(addDays(d("2026-12-31"), 1))).toBe("2027-01-01");
  expect(formatDate(addDays(d("2026-03-01"), -1))).toBe("2026-02-28");
  expect(formatDate(addMonths(d("2026-01-31"), 1))).toBe("2026-02-28");
  expect(formatDate(addMonths(d("2026-01-15"), -1))).toBe("2025-12-15");
  // 2026-12-29 is a Tuesday.
  expect(weekday(d("2026-12-29"))).toBe(2);
  expect(formatDate(startOfWeek(d("2026-12-29"), 1))).toBe("2026-12-28");
  expect(formatDate(startOfWeek(d("2026-12-29"), 7))).toBe("2026-12-27");
  expect(formatDate(startOfWeek(d("2026-12-27"), 7))).toBe("2026-12-27");
});

test("a time in a zone is an instant and back", () => {
  const instant = instantOf(
    d("2026-12-29"),
    { hour: 9, minute: 30 },
    "Asia/Taipei",
  );
  expect(new Date(instant).toISOString()).toBe("2026-12-29T01:30:00.000Z");
  expect(civilAt(instant, "Asia/Taipei")).toEqual({
    date: d("2026-12-29"),
    time: { hour: 9, minute: 30 },
  });
  expect(civilAt(instant, "America/Los_Angeles").date).toEqual(d("2026-12-28"));
});

test("times that daylight saving time skips or repeats", () => {
  const zone = "America/New_York";
  // Clocks jumped from 02:00 to 03:00 on 2026-03-08.
  const skipped = instantOf(d("2026-03-08"), { hour: 2, minute: 30 }, zone);
  expect(new Date(skipped).toISOString()).toBe("2026-03-08T07:30:00.000Z");
  expect(civilAt(skipped, zone).time).toEqual({ hour: 3, minute: 30 });
  // And from 02:00 back to 01:00 on 2026-11-01: the first 01:30.
  const twice = instantOf(d("2026-11-01"), { hour: 1, minute: 30 }, zone);
  expect(new Date(twice).toISOString()).toBe("2026-11-01T05:30:00.000Z");
});

test("only real time zones are zones", () => {
  expect(isTimeZone("Europe/Paris")).toBe(true);
  expect(isTimeZone("UTC")).toBe(true);
  expect(isTimeZone("Mars/Olympus")).toBe(false);
  expect(isTimeZone("")).toBe(false);
});

test("days between dates count calendar days, across years and leap days", () => {
  expect(daysBetween(d("2026-12-29"), d("2027-01-05"))).toBe(7);
  expect(daysBetween(d("2027-01-05"), d("2026-12-29"))).toBe(-7);
  expect(daysBetween(d("2028-02-28"), d("2028-03-01"))).toBe(2);
  expect(daysBetween(d("2026-02-28"), d("2026-03-01"))).toBe(1);
  // A day that daylight saving time shortens is still one day.
  expect(daysBetween(d("2026-03-08"), d("2026-03-09"))).toBe(1);
  expect(sameDate(d("2026-12-29"), addDays(d("2026-12-28"), 1))).toBe(true);
  expect(sameDate(d("2026-12-29"), d("2026-11-29"))).toBe(false);
  expect(sameDate(d("2026-12-29"), d("2025-12-29"))).toBe(false);
});

test("the day at an instant depends on the zone", () => {
  // 23:30 in UTC on New Year's Eve is already the new year in Taipei.
  const instant = Date.UTC(2026, 11, 31, 23, 30);
  expect(dateAt(instant, "UTC")).toEqual(d("2026-12-31"));
  expect(dateAt(instant, "Asia/Taipei")).toEqual(d("2027-01-01"));
  expect(dateAt(instant, "America/New_York")).toEqual(d("2026-12-31"));
});

test("a day starts at midnight, or when its first hour begins", () => {
  expect(
    new Date(startOfDay(d("2026-12-29"), "Asia/Taipei")).toISOString(),
  ).toBe("2026-12-28T16:00:00.000Z");
  // The day clocks spring forward still starts at midnight in New York,
  // and is 23 hours long.
  const zone = "America/New_York";
  const short = startOfDay(d("2026-03-08"), zone);
  expect(startOfDay(d("2026-03-09"), zone) - short).toBe(23 * 3_600_000);
  // Sao Paulo moved its clocks from midnight to 01:00 on 2018-11-04, so
  // that day had no midnight and began at 01:00.
  const skipped = startOfDay(d("2018-11-04"), "America/Sao_Paulo");
  expect(new Date(skipped).toISOString()).toBe("2018-11-04T03:00:00.000Z");
  expect(civilAt(skipped, "America/Sao_Paulo")).toEqual({
    date: d("2018-11-04"),
    time: { hour: 1, minute: 0 },
  });
});
