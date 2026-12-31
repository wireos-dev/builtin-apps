import { expect, test } from "bun:test";
import { Capabilities_HourCycle } from "viewwire/protocol";
import { BENCH_CAPABILITIES, Bench } from "viewwire/testing";
import { instantOf } from "../../shared/src/dates.ts";
import { ClockApp, RING_NOTICE } from "../src/app.tsx";
import { Clock } from "../src/clock.ts";

const ZONE = "Asia/Taipei";
const at = (day: number, hour: number, minute = 0) =>
  instantOf({ year: 2026, month: 12, day }, { hour, minute }, ZONE);

function open() {
  const time = { now: at(31, 10) };
  const clock = new Clock({ now: () => time.now });
  const bench = new Bench(new ClockApp(clock, { now: () => time.now }));
  bench.capabilities({
    ...BENCH_CAPABILITIES,
    timeZone: ZONE,
    locale: "en-US",
    hourCycle: Capabilities_HourCycle.HOUR_CYCLE_24,
  });
  return { bench, clock, time };
}

test("a city is added from the field, with how far its clock is from here", () => {
  const { bench, clock } = open();
  expect(bench.texts()).toContain("Taipei");
  expect(bench.texts()).toContain("10:00");
  expect(bench.texts()).toContain("No World Clocks");
  bench.typeInto("Add a City", "Paris");
  expect(bench.texts()).toContain("Europe/Paris");
  bench.submit();
  expect(clock.worldClocks().map((world) => world.timeZone)).toEqual([
    "Europe/Paris",
  ]);
  expect(bench.texts()).toContain("Today, −7 hrs");
  expect(bench.texts()).toContain("03:00");
  bench.tapText("Remove");
  expect(clock.worldClocks()).toEqual([]);
});

test("an alarm is made in the sheet, turned off, and goes off as an alert", () => {
  const { bench, clock, time } = open();
  bench.tapText("Alarms");
  expect(bench.texts()).toContain(RING_NOTICE);
  bench.tapText("New Alarm");
  // A new alarm starts at the next whole hour.
  expect(bench.texts()).toContain("11:00");
  bench.typeInto("Label", "Stretch");
  bench.tapText("Save");
  const [alarm] = clock.alarms();
  expect(alarm).toMatchObject({ hour: 11, minute: 0, label: "Stretch" });
  time.now = at(31, 11);
  bench.tick();
  expect(bench.texts()).toContain("Snooze");
  bench.tapText("Stop");
  expect(bench.texts()).not.toContain("Snooze");
  // It rang once, and is off now.
  expect(clock.alarms()[0]?.enabled).toBe(false);
});

test("a snoozed alarm rings again after the snooze", () => {
  const { bench, clock, time } = open();
  clock.createAlarm({ hour: 10, minute: 1, label: "Wake" });
  time.now = at(31, 10, 1);
  bench.tick();
  bench.tapText("Snooze");
  expect(bench.texts()).not.toContain("Wake");
  time.now = at(31, 10, 9);
  bench.tick();
  expect(bench.texts()).not.toContain("Wake");
  time.now = at(31, 10, 10);
  bench.tick();
  expect(bench.texts()).toContain("Wake");
});

test("the stopwatch starts, laps, stops, and resets", () => {
  const { bench, clock, time } = open();
  bench.tapText("Stopwatch");
  expect(bench.texts()).toContain("00:00.0");
  bench.tapText("Start");
  time.now += 1_200;
  bench.tick();
  expect(bench.texts()).toContain("00:01.2");
  bench.tapText("Lap");
  expect(bench.texts()).toContain("Lap 1");
  bench.tapText("Stop");
  bench.tapText("Reset");
  expect(clock.elapsed()).toBe(0);
  expect(bench.texts()).not.toContain("Lap 1");
});

test("the timer is set with its steppers, runs, and says when it ends", () => {
  const { bench, clock, time } = open();
  bench.tapText("Timer");
  expect(bench.texts()).toContain(RING_NOTICE);
  expect(bench.texts()).toContain("5:00");
  bench.tapText("1 min");
  expect(clock.timer().state).toBe("running");
  time.now += 30_000;
  bench.tick();
  expect(bench.texts()).toContain("0:30");
  bench.tapText("Pause");
  expect(bench.texts()).toContain("Resume");
  bench.tapText("Resume");
  time.now += 30_000;
  bench.tick();
  expect(bench.texts()).toContain("Time's up");
  bench.tapText("Stop");
  expect(bench.texts()).not.toContain("Time's up");
});
