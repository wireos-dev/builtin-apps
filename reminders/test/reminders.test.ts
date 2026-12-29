import { expect, test } from "bun:test";
import {
  type ReminderChange,
  ReminderError,
  Reminders,
} from "../src/reminders.ts";
import { SqliteReminderStore } from "../src/store.ts";

function make(): {
  reminders: Reminders;
  changes: ReminderChange[];
  clock: { now: number };
} {
  let id = 0;
  const clock = { now: 1_000 };
  const reminders = new Reminders(new SqliteReminderStore(":memory:"), {
    now: () => clock.now,
    newId: () => `id-${++id}`,
  });
  const changes: ReminderChange[] = [];
  reminders.onChange((change) => changes.push(change));
  return { reminders, changes, clock };
}

const ZONE = "Asia/Taipei";

test("reminders are made, completed, and deleted by their IDs", () => {
  const { reminders, changes, clock } = make();
  const milk = reminders.create({ title: "Milk" });
  expect(milk).toMatchObject({
    id: "id-1",
    due: null,
    alarm: false,
    completed: null,
  });
  clock.now = 5_000;
  expect(reminders.complete("id-1").completed).toBe(5_000);
  // Completing again keeps when it was first completed.
  clock.now = 6_000;
  expect(reminders.complete("id-1").completed).toBe(5_000);
  expect(reminders.list()).toEqual([]);
  expect(reminders.list(true).map((r) => r.title)).toEqual(["Milk"]);
  expect(reminders.complete("id-1", false).completed).toBeNull();
  expect(reminders.update("id-1", { title: "Oat milk" }).title).toBe(
    "Oat milk",
  );
  expect(reminders.delete("id-1")).toBe(true);
  expect(reminders.delete("id-1")).toBe(false);
  expect(() => reminders.complete("id-1")).toThrow(ReminderError);
  expect(changes.map((c) => c.kind)).toEqual([
    "created",
    "updated",
    "updated",
    "updated",
    "updated",
    "deleted",
  ]);
});

test("the list is by when each is due, those due on no day last", () => {
  const { reminders, clock } = make();
  reminders.create({ title: "Someday" });
  clock.now = 2_000;
  reminders.create({
    title: "Later",
    due: { kind: "date", date: "2027-01-05" },
  });
  reminders.create({
    title: "Soon",
    due: {
      kind: "time",
      at: Date.parse("2026-12-30T01:00:00Z"),
      timeZone: ZONE,
    },
  });
  reminders.create({ title: "Also someday" });
  const done = reminders.create({ title: "Done" });
  reminders.complete(done.id);
  expect(reminders.list().map((r) => r.title)).toEqual([
    "Soon",
    "Later",
    "Someday",
    "Also someday",
  ]);
  expect(reminders.list(true).at(-1)?.title).toBe("Done");
});

test("a day is listed as it starts where the user is", () => {
  const { reminders } = make();
  const zone = "America/Los_Angeles";
  reminders.create({
    title: "Wednesday",
    due: { kind: "date", date: "2026-12-30" },
  });
  // 17:00 on Tuesday in Los Angeles, which is Wednesday in UTC.
  reminders.create({
    title: "Tuesday evening",
    due: {
      kind: "time",
      at: Date.parse("2026-12-30T01:00:00Z"),
      timeZone: zone,
    },
  });
  // 08:00 on Wednesday in Los Angeles.
  reminders.create({
    title: "Wednesday morning",
    due: {
      kind: "time",
      at: Date.parse("2026-12-30T16:00:00Z"),
      timeZone: zone,
    },
  });
  expect(reminders.list(false, zone).map((r) => r.title)).toEqual([
    "Tuesday evening",
    "Wednesday",
    "Wednesday morning",
  ]);
  expect(() => reminders.list(false, "Nowhere")).toThrow("no time zone");
});

test("alarms go off for open reminders due at a time", () => {
  const { reminders } = make();
  const due = (at: number, alarm = true) =>
    reminders.create({
      title: `at ${at}`,
      due: { kind: "time", at, timeZone: ZONE },
      alarm,
    });
  due(100);
  due(200);
  due(250, false);
  const done = due(300);
  reminders.complete(done.id);
  reminders.create({
    title: "day",
    due: { kind: "date", date: "2026-12-30" },
    alarm: true,
  });
  expect(reminders.alarms(100, 400).map((r) => r.title)).toEqual(["at 200"]);
  expect(reminders.alarms(0, 400).map((r) => r.title)).toEqual([
    "at 100",
    "at 200",
  ]);
});

test("what a reminder is made with is checked", () => {
  const { reminders } = make();
  expect(() =>
    reminders.create({ title: "x", due: { kind: "date", date: "2026-02-30" } }),
  ).toThrow("YYYY-MM-DD");
  expect(() =>
    reminders.create({
      title: "x",
      due: { kind: "time", at: 1.5, timeZone: ZONE },
    }),
  ).toThrow("whole milliseconds");
  expect(() =>
    reminders.create({
      title: "x",
      due: { kind: "time", at: 1, timeZone: "Nope" },
    }),
  ).toThrow("no time zone");
  expect(() => reminders.create({ title: "x".repeat(1025) })).toThrow("title");
});

test("search finds text in titles and notes", () => {
  const { reminders } = make();
  reminders.create({ title: "Call Mom" });
  reminders.create({ title: "Gift", notes: "ask MOM first" });
  reminders.create({ title: "Gym" });
  expect(
    reminders
      .search("mom")
      .map((r) => r.title)
      .sort(),
  ).toEqual(["Call Mom", "Gift"]);
  expect(reminders.search(" ")).toEqual([]);
});

test("an update changes only what it names, and a refused one nothing", () => {
  const { reminders, changes } = make();
  const rent = reminders.create({
    title: "Pay rent",
    notes: "by transfer",
    due: { kind: "date", date: "2027-01-01" },
  });
  const moved = reminders.update(rent.id, {
    due: { kind: "date", date: "2027-01-02" },
  });
  expect(moved).toMatchObject({ title: "Pay rent", notes: "by transfer" });
  expect(() =>
    reminders.update(rent.id, { due: { kind: "weekly" } as never }),
  ).toThrow("due on a day or at a time");
  expect(() =>
    reminders.update(rent.id, { notes: "x".repeat(65_537) }),
  ).toThrow("notes is text");
  expect(() => reminders.update("nobody", {})).toThrow("no reminder nobody");
  expect(reminders.get(rent.id)).toEqual(moved);
  expect(changes.map((c) => c.kind)).toEqual(["created", "updated"]);
});
