// Days and instants from a fixed seed, in zones whose changes of offset
// are of every kind: whole hours, half and quarter hours, half-hour
// daylight saving time, a zone south of the equator, and none at all.

import { expect, test } from "bun:test";
import {
  addDays,
  addMonths,
  type CivilDate,
  civilAt,
  daysBetween,
  daysInMonth,
  formatDate,
  instantOf,
  parseDate,
  weekday,
} from "../src/dates.ts";

const ZONES = [
  "America/New_York",
  "Europe/London",
  "Australia/Lord_Howe",
  "Asia/Kathmandu",
  "Pacific/Chatham",
  "America/St_Johns",
  "America/Sao_Paulo",
  "Asia/Taipei",
  "UTC",
];

/** SplitMix64's step, in 32 bits: enough to pick dates. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return ((z ^ (z >>> 16)) >>> 0) / 2 ** 32;
  };
}

/** Picked: enough cases to meet every zone's changes many times, in well
 * under a second. */
const CASES = 2_000;
const MINUTE_MS = 60_000;
/** The instants picked lie in 2000 to 2040, around every change of the
 * zones above in this century, past and planned. */
const FIRST = Date.UTC(2000, 0, 1);
const LAST = Date.UTC(2040, 0, 1);

test("a clock's time at any instant is that instant again, or the first time it showed so", () => {
  const next = random(0x0da7e5);
  for (let i = 0; i < CASES; i += 1) {
    const zone = ZONES[Math.floor(next() * ZONES.length)] as string;
    const instant =
      FIRST + Math.floor((next() * (LAST - FIRST)) / MINUTE_MS) * MINUTE_MS;
    const shown = civilAt(instant, zone);
    const back = instantOf(shown.date, shown.time, zone);
    const why = `${zone} ${new Date(instant).toISOString()}`;
    expect(civilAt(back, zone), why).toEqual(shown);
    // A time shown twice, as clocks go back, is the first of the two.
    expect(back, why).toBeLessThanOrEqual(instant);
    expect(instant - back, why).toBeLessThanOrEqual(60 * MINUTE_MS);
  }
});

test("a time on any day is shown as it is, or moved later by a change that skips it", () => {
  const next = random(0x71e5);
  for (let i = 0; i < CASES; i += 1) {
    const zone = ZONES[Math.floor(next() * ZONES.length)] as string;
    const date = addDays(
      { year: 2000, month: 1, day: 1 },
      Math.floor(next() * 14_600),
    );
    const time = {
      hour: Math.floor(next() * 24),
      minute: Math.floor(next() * 4) * 15,
    };
    const shown = civilAt(instantOf(date, time, zone), zone);
    const why = `${zone} ${formatDate(date)} ${time.hour}:${time.minute}`;
    const minutes = (t: { hour: number; minute: number }) =>
      t.hour * 60 + t.minute;
    const later =
      daysBetween(date, shown.date) * 24 * 60 +
      minutes(shown.time) -
      minutes(time);
    // At most an hour skipped, as every zone above skips.
    expect(later, why).toBeGreaterThanOrEqual(0);
    expect(later, why).toBeLessThanOrEqual(60);
  }
});

test("dates are counted alike by every function, in every year", () => {
  const next = random(0xca1e);
  for (let i = 0; i < CASES; i += 1) {
    // Years 1 to 9999, which YYYY-MM-DD writes.
    const year = 1 + Math.floor(next() * 9999);
    const month = 1 + Math.floor(next() * 12);
    const date: CivilDate = {
      year,
      month,
      day: 1 + Math.floor(next() * daysInMonth(year, month)),
    };
    const why = formatDate(date);
    expect(parseDate(formatDate(date)), why).toEqual(date);
    const days = Math.floor(next() * 800) - 400;
    const moved = addDays(date, days);
    if (moved.year < 1 || moved.year > 9999) {
      continue;
    }
    expect(daysBetween(date, moved), why).toBe(days);
    expect(weekday(moved), why).toBe(
      ((((weekday(date) - 1 + days) % 7) + 7) % 7) + 1,
    );
    const month1 = addMonths(date, 1);
    expect(daysBetween(date, month1), why).toBeGreaterThanOrEqual(28);
    expect(daysBetween(date, month1), why).toBeLessThanOrEqual(31);
  }
});

test("leap years are the Gregorian calendar's, in the first century too", () => {
  for (const [year, days] of [
    [2000, 29],
    [1900, 28],
    [2024, 29],
    [4, 29],
    [100, 28],
    [400, 29],
    [1, 28],
  ] as const) {
    expect(daysInMonth(year, 2), String(year)).toBe(days);
  }
  expect(parseDate("0004-02-29")).toEqual({ year: 4, month: 2, day: 29 });
  expect(formatDate(addDays({ year: 50, month: 12, day: 31 }, 1))).toBe(
    "0051-01-01",
  );
});
