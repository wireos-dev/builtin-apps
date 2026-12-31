import { expect, test } from "bun:test";
import { instantOf } from "../../shared/src/dates.ts";
import {
  Clock,
  ClockError,
  MAX_TIMER_MS,
  cityOf,
  findTimeZones,
  formatCountdown,
  formatElapsed,
} from "../src/clock.ts";

const ZONE = "Asia/Taipei";
const at = (day: number, hour: number, minute = 0) =>
  instantOf({ year: 2026, month: 12, day }, { hour, minute }, ZONE);

function setUp() {
  const time = { now: at(31, 10) };
  const clock = new Clock({ now: () => time.now });
  return { clock, time };
}

test("a time zone is found by its city or its ID", () => {
  expect(findTimeZones("taipei")).toEqual(["Asia/Taipei"]);
  expect(findTimeZones("New York")[0]).toBe("America/New_York");
  expect(findTimeZones("Europe/Paris")[0]).toBe("Europe/Paris");
  expect(findTimeZones("   ")).toEqual([]);
  expect(findTimeZones("Atlantis")).toEqual([]);
  expect(cityOf("America/Los_Angeles")).toBe("Los Angeles");
});

test("world clocks are added once each, and removed", () => {
  const { clock } = setUp();
  const paris = clock.addWorldClock("Europe/Paris");
  expect(paris.label).toBe("Paris");
  expect(() => clock.addWorldClock("Europe/Paris")).toThrow(ClockError);
  expect(() => clock.addWorldClock("Mars/Olympus")).toThrow(ClockError);
  expect(clock.removeWorldClock(paris.id)).toBe(true);
  expect(clock.removeWorldClock(paris.id)).toBe(false);
});

test("a one-time alarm rings once and turns off; a daily one stays", () => {
  const { clock } = setUp();
  const once = clock.createAlarm({ hour: 10, minute: 30, label: "Tea" });
  const daily = clock.createAlarm({ hour: 10, minute: 30, repeats: true });
  expect(clock.rings(at(31, 10), at(31, 10, 29), ZONE)).toEqual([]);
  const rung = clock.rings(at(31, 10, 29), at(31, 10, 31), ZONE);
  expect(rung.map((ring) => ring.id).sort()).toEqual(
    [once.id, daily.id].sort(),
  );
  expect(clock.alarm(once.id)?.enabled).toBe(false);
  expect(clock.alarm(daily.id)?.enabled).toBe(true);
  // The next day only the daily one.
  const next = clock.rings(at(32, 10), at(32, 11), ZONE);
  expect(next.map((ring) => ring.id)).toEqual([daily.id]);
});

test("an alarm's next ring is today if its time is ahead, else tomorrow", () => {
  const { clock } = setUp();
  const late = clock.createAlarm({ hour: 22, minute: 0 });
  const early = clock.createAlarm({ hour: 7, minute: 0 });
  expect(clock.nextRing(late, at(31, 10), ZONE)).toBe(at(31, 22));
  expect(clock.nextRing(early, at(31, 10), ZONE)).toBe(at(32, 7));
  expect(clock.alarms().map((alarm) => alarm.hour)).toEqual([7, 22]);
  const off = clock.updateAlarm(early.id, { enabled: false });
  expect(clock.nextRing(off, at(31, 10), ZONE)).toBeNull();
});

test("an alarm's time and label are checked", () => {
  const { clock } = setUp();
  expect(() => clock.createAlarm({ hour: 24, minute: 0 })).toThrow(ClockError);
  expect(() => clock.createAlarm({ hour: 7, minute: 0.5 })).toThrow(ClockError);
  expect(() =>
    clock.createAlarm({ hour: 7, minute: 0, label: "a\nb" }),
  ).toThrow(ClockError);
  expect(() => clock.patchedAlarm("nope", {})).toThrow(ClockError);
});

test("the timer counts down, pauses, resumes, and rings at its end", () => {
  const { clock, time } = setUp();
  clock.startTimer(60_000, "Eggs");
  time.now += 20_000;
  expect(clock.remaining()).toBe(40_000);
  clock.pauseTimer();
  time.now += 100_000;
  expect(clock.remaining()).toBe(40_000);
  clock.resumeTimer();
  const start = time.now;
  time.now += 40_000;
  const rung = clock.rings(start, time.now, ZONE);
  expect(rung).toEqual([
    { kind: "timer", id: "timer", label: "Eggs", at: start + 40_000 },
  ]);
  expect(clock.timer()).toEqual({ state: "idle", durationMs: 60_000 });
  expect(() => clock.startTimer(MAX_TIMER_MS + 1000)).toThrow(ClockError);
  expect(() => clock.startTimer(0)).toThrow(ClockError);
  expect(() => clock.pauseTimer()).toThrow(ClockError);
});

test("the stopwatch runs, keeps laps, stops, and resets", () => {
  const { clock, time } = setUp();
  clock.startStopwatch();
  time.now += 1_500;
  clock.lap();
  time.now += 2_000;
  clock.stopStopwatch();
  time.now += 10_000;
  expect(clock.elapsed()).toBe(3_500);
  expect(clock.stopwatch().laps).toEqual([1_500]);
  clock.startStopwatch();
  time.now += 500;
  expect(clock.elapsed()).toBe(4_000);
  clock.resetStopwatch();
  expect(clock.elapsed()).toBe(0);
});

test("times are written as a timer and a stopwatch show them", () => {
  expect(formatCountdown(65_000)).toBe("1:05");
  expect(formatCountdown(64_001)).toBe("1:05");
  expect(formatCountdown(3_600_000)).toBe("1:00:00");
  expect(formatCountdown(0)).toBe("0:00");
  expect(formatElapsed(61_234)).toBe("01:01.2");
  expect(formatElapsed(3_661_000)).toBe("1:01:01.0");
});
