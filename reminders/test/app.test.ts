import { expect, test } from "bun:test";
import { Capabilities_HourCycle } from "viewwire/protocol";
import { BENCH_CAPABILITIES, Bench } from "viewwire/testing";
import { instantOf } from "../../shared/src/dates.ts";
import { ALERT_MS, RemindersApp } from "../src/app.tsx";
import { Reminders } from "../src/reminders.ts";
import { SqliteReminderStore } from "../src/store.ts";

const ZONE = "Asia/Taipei";
const at = (day: number, hour: number, minute = 0) =>
  instantOf({ year: 2026, month: 12, day }, { hour, minute }, ZONE);

function open() {
  const clock = { now: at(29, 10) };
  const reminders = new Reminders(new SqliteReminderStore(":memory:"), {
    now: () => clock.now,
  });
  const bench = new Bench(
    new RemindersApp(reminders, { now: () => clock.now }),
  );
  bench.capabilities({
    ...BENCH_CAPABILITIES,
    timeZone: ZONE,
    locale: "en-US",
    hourCycle: Capabilities_HourCycle.HOUR_CYCLE_24,
  });
  return { bench, reminders, clock };
}

/** Taps the check box at the start of the row of `title`. */
function check(bench: Bench, title: string): void {
  const [x, y, , height] = bench.rectOf(title);
  bench.tap(x - 24, y + height / 2);
}

test("reminders are added from the field, which empties", () => {
  const { bench, reminders } = open();
  expect(bench.texts()).toContain("No Reminders");
  bench.typeInto("New Reminder", "Buy milk");
  bench.submit();
  bench.typeInto("New Reminder", "  ");
  bench.submit();
  expect(reminders.list().map((r) => r.title)).toEqual(["Buy milk"]);
  expect(bench.field("New Reminder").value).toBe("");
  expect(bench.texts()).toContain("Buy milk");
});

test("a reminder is completed with its check box, and comes back", () => {
  const { bench, reminders } = open();
  reminders.create({ title: "Call Ann" });
  bench.sync();
  check(bench, "Call Ann");
  expect(bench.texts()).not.toContain("Call Ann");
  bench.tapText("Show Completed");
  expect(bench.texts()).toContain("✓");
  check(bench, "Call Ann");
  expect(reminders.list()[0]?.completed).toBeNull();
});

test("the sheet gives a reminder a day, a time, and an alarm", () => {
  const { bench, reminders } = open();
  const { id } = reminders.create({ title: "Pay rent" });
  bench.sync();
  bench.tapText("Pay rent");
  expect(bench.texts()).toContain("Details");
  bench.tapText("Time");
  bench.tapText("Alarm");
  bench.typeInto("Notes", "the landlord's account");
  bench.tapText("Done");
  expect(reminders.get(id)).toMatchObject({
    notes: "the landlord's account",
    due: { kind: "time", at: at(30, 9), timeZone: ZONE },
    alarm: true,
  });
  expect(bench.texts()).toContain("⏰ Tomorrow, 09:00");
  bench.tapText("Pay rent");
  bench.tapText("Date");
  bench.tapText("Done");
  expect(reminders.get(id)).toMatchObject({ due: null, alarm: false });
});

test("an alarm shows an alert while the app runs, until it is dismissed", () => {
  const { bench, reminders, clock } = open();
  reminders.create({
    title: "Stand up",
    due: { kind: "time", at: at(29, 10, 5), timeZone: ZONE },
    alarm: true,
  });
  reminders.create({
    title: "Quietly",
    due: { kind: "time", at: at(29, 10, 5), timeZone: ZONE },
  });
  bench.sync();
  bench.tick();
  expect(bench.texts()).not.toContain("Reminder");
  clock.now = at(29, 10, 5);
  bench.tick();
  expect(bench.texts().filter((text) => text === "Stand up").length).toBe(2);
  // Overdue now, in red.
  expect(bench.texts()).toContain("Today, 10:05");
  bench.tapText("Reminder");
  expect(bench.texts()).not.toContain("Reminder");
  // An alarm goes off once, and an alert goes by itself.
  clock.now += 1_000;
  bench.tick();
  expect(bench.texts()).not.toContain("Reminder");
  reminders.create({
    title: "Again",
    due: { kind: "time", at: clock.now + 500, timeZone: ZONE },
    alarm: true,
  });
  clock.now += 1_000;
  bench.tick();
  expect(bench.texts()).toContain("Reminder");
  clock.now += ALERT_MS;
  bench.tick();
  expect(bench.texts()).not.toContain("Reminder");
});

test("deleting from the sheet takes the reminder away", () => {
  const { bench, reminders } = open();
  reminders.create({ title: "Old" });
  bench.sync();
  bench.tapText("Old");
  bench.tapText("Delete Reminder");
  expect(reminders.list()).toEqual([]);
});

test("a reminder due on a day is moved to another day in the sheet", () => {
  const { bench, reminders } = open();
  const { id } = reminders.create({
    title: "Return books",
    due: { kind: "date", date: "2026-12-31" },
  });
  reminders.create({
    title: "Water plants",
    due: { kind: "date", date: "2026-12-28" },
  });
  bench.sync();
  // Days after tomorrow, and past ones, are written out.
  expect(bench.texts()).toContain("Thu, Dec 31");
  expect(bench.texts()).toContain("Mon, Dec 28");
  bench.tapText("Return books");
  expect(bench.texts()).toContain("Thu, Dec 31, 2026");
  // A day without a time has no clock and no alarm.
  expect(bench.texts()).not.toContain("Alarm");
  bench.tapText("›");
  expect(bench.texts()).toContain("Fri, Jan 1, 2027");
  bench.tapText("Done");
  expect(reminders.get(id)?.due).toEqual({ kind: "date", date: "2027-01-01" });
  expect(bench.texts()).toContain("Fri, Jan 1");
});

test("a time turns on a day, and turning the time off turns off the alarm", () => {
  const { bench, reminders } = open();
  const { id } = reminders.create({ title: "Stretch" });
  bench.sync();
  expect(bench.tickInterval()).toBe(1_000);
  bench.tapText("Stretch");
  bench.tapText("Date");
  // A day starts at tomorrow.
  expect(bench.texts()).toContain("Wed, Dec 30, 2026");
  bench.tapText("Date");
  expect(bench.texts()).not.toContain("Wed, Dec 30, 2026");
  bench.tapText("Time");
  expect(bench.texts()).toContain("Wed, Dec 30, 2026");
  expect(bench.texts()).toContain("09:00");
  bench.tapText("Alarm");
  bench.tapText("Time");
  expect(bench.texts()).not.toContain("Alarm");
  bench.tapText("Done");
  expect(reminders.get(id)).toMatchObject({
    due: { kind: "date", date: "2026-12-30" },
    alarm: false,
  });
  expect(bench.texts()).toContain("Tomorrow");
});

test("a cancelled change leaves the reminder as it was", () => {
  const { bench, reminders } = open();
  const old = reminders.create({ title: "Call Ann" });
  bench.sync();
  bench.tapText("Call Ann");
  bench.typeInto("Call Ann", "Call Bob");
  bench.tapText("Time");
  // A tap inside the sheet, not on a control, keeps it open.
  bench.tapText("Details");
  expect(bench.texts()).toContain("Details");
  bench.tapText("Cancel");
  expect(bench.texts()).not.toContain("Details");
  expect(reminders.get(old.id)).toEqual(old);
  // A tap on the dimmed list around the sheet cancels too.
  bench.tapText("Call Ann");
  bench.typeInto("Call Ann", "Call Bob");
  bench.tap(10, 590);
  expect(bench.texts()).not.toContain("Details");
  expect(reminders.get(old.id)).toEqual(old);
});

test("a title that is too long is refused, and the sheet says why", () => {
  const { bench, reminders } = open();
  const old = reminders.create({ title: "Short" });
  bench.sync();
  bench.tapText("Short");
  bench.typeInto("Short", "x".repeat(1025));
  bench.tapText("Done");
  const reason = "a title is text of at most 1024 characters";
  expect(bench.texts()).toContain(reason);
  expect(reminders.get(old.id)).toEqual(old);
  bench.typeInto("x".repeat(1025), "Shorter");
  expect(bench.texts()).not.toContain(reason);
  bench.tapText("Done");
  expect(reminders.get(old.id)?.title).toBe("Shorter");
});
