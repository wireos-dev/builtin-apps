import { expect, test } from "bun:test";
import { instantOf, parseDate } from "../../shared/src/dates.ts";
import { Calendar, CalendarError, type EventChange } from "../src/events.ts";
import { SqliteEventStore } from "../src/store.ts";

const ZONE = "Asia/Taipei";

function at(date: string, hour: number, minute = 0, zone = ZONE): number {
  const day = parseDate(date);
  if (day === undefined) {
    throw new Error(date);
  }
  return instantOf(day, { hour, minute }, zone);
}

function makeCalendar(): { calendar: Calendar; changes: EventChange[] } {
  let id = 0;
  const calendar = new Calendar(new SqliteEventStore(":memory:"), {
    now: () => 1_000,
    newId: () => `id-${++id}`,
  });
  const changes: EventChange[] = [];
  calendar.onChange((change) => changes.push(change));
  return { calendar, changes };
}

const timed = (start: number, end: number) =>
  ({ kind: "timed", start, end, timeZone: ZONE }) as const;

test("events are made, changed, and deleted by their IDs", () => {
  const { calendar, changes } = makeCalendar();
  const lunch = calendar.create({
    title: "Lunch",
    time: timed(at("2026-12-29", 12), at("2026-12-29", 13)),
  });
  expect(lunch).toMatchObject({ id: "id-1", notes: "", created: 1_000 });
  expect(calendar.get("id-1")).toEqual(lunch);
  const moved = calendar.update("id-1", { title: "Long lunch" });
  expect(moved.time).toEqual(lunch.time);
  expect(calendar.get("id-1")?.title).toBe("Long lunch");
  expect(calendar.delete("id-1")).toBe(true);
  expect(calendar.delete("id-1")).toBe(false);
  expect(calendar.get("id-1")).toBeUndefined();
  expect(changes.map((change) => change.kind)).toEqual([
    "created",
    "updated",
    "deleted",
  ]);
  expect(() => calendar.update("id-1", {})).toThrow(CalendarError);
});

test("days list what happens on them, all-day events first", () => {
  const { calendar } = makeCalendar();
  calendar.create({
    title: "Late",
    time: timed(at("2026-12-29", 23), at("2026-12-30", 1)),
  });
  calendar.create({
    title: "Early",
    time: timed(at("2026-12-29", 8), at("2026-12-29", 9)),
  });
  calendar.create({
    title: "Trip",
    time: { kind: "allDay", startDate: "2026-12-28", endDate: "2026-12-30" },
  });
  calendar.create({
    title: "Tomorrow",
    time: timed(at("2026-12-30", 10), at("2026-12-30", 10)),
  });
  const titles = (from: string, to: string, zone = ZONE) =>
    calendar.listDays(from, to, zone).map((event) => event.title);
  expect(titles("2026-12-29", "2026-12-29")).toEqual(["Trip", "Early", "Late"]);
  expect(titles("2026-12-30", "2026-12-30")).toEqual([
    "Trip",
    "Late",
    "Tomorrow",
  ]);
  expect(titles("2026-12-31", "2027-01-31")).toEqual([]);
  // Where the user is, 8:00 in Taipei is the day before.
  expect(titles("2026-12-28", "2026-12-28", "America/Los_Angeles")).toEqual([
    "Trip",
    "Early",
  ]);
  expect(() => calendar.listDays("2026-12-30", "2026-12-29", ZONE)).toThrow(
    "no days",
  );
  expect(() => calendar.listDays("2026-01-01", "2029-01-01", ZONE)).toThrow(
    "too many days",
  );
});

test("what an event is made with is checked", () => {
  const { calendar } = makeCalendar();
  const bad = (time: unknown) => () =>
    calendar.create({ title: "x", time: time as never });
  expect(bad(timed(2, 1))).toThrow("ends after it starts");
  expect(bad({ kind: "timed", start: 0, end: 1, timeZone: "Nowhere" })).toThrow(
    "no time zone",
  );
  expect(
    bad({ kind: "allDay", startDate: "2026-02-30", endDate: "2026-03-01" }),
  ).toThrow("YYYY-MM-DD");
  expect(bad({ kind: "weekly" })).toThrow("timed or all-day");
  expect(() =>
    calendar.create({ title: "x".repeat(1025), time: timed(0, 0) }),
  ).toThrow("title");
});

test("search finds text in titles and notes, the latest first", () => {
  const { calendar } = makeCalendar();
  calendar.create({ title: "Dentist", time: timed(0, 1) });
  calendar.create({
    title: "Call",
    notes: "ask the dentist about 100%",
    time: timed(5, 6),
  });
  calendar.create({ title: "Gym", time: timed(9, 10) });
  expect(calendar.search("DENTIST").map((event) => event.title)).toEqual([
    "Call",
    "Dentist",
  ]);
  expect(calendar.search("100%").length).toBe(1);
  expect(calendar.search("_").length).toBe(0);
  expect(calendar.search("  ")).toEqual([]);
});

test("an update that is refused changes nothing", () => {
  const { calendar, changes } = makeCalendar();
  const event = calendar.create({ title: "Lunch", time: timed(0, 60_000) });
  expect(() =>
    calendar.update(event.id, { notes: "x".repeat(65_537) }),
  ).toThrow("notes are text");
  expect(() => calendar.update(event.id, { time: timed(0.5, 60_000) })).toThrow(
    "whole milliseconds",
  );
  expect(() =>
    calendar.update(event.id, {
      time: { kind: "allDay", startDate: "2026-12-30", endDate: "2026-12-29" },
    }),
  ).toThrow("ends after it starts");
  expect(() =>
    calendar.update(event.id, { title: 7 as unknown as string }),
  ).toThrow("title");
  expect(calendar.get(event.id)).toEqual(event);
  expect(changes.map((change) => change.kind)).toEqual(["created"]);
  // Notes at the limit are kept, and a one-day all-day event is fine.
  const kept = calendar.update(event.id, {
    notes: "x".repeat(65_536),
    time: { kind: "allDay", startDate: "2026-12-29", endDate: "2026-12-29" },
  });
  expect(calendar.get(event.id)).toEqual(kept);
});

test("days are listed only in a real time zone", () => {
  const { calendar } = makeCalendar();
  expect(() =>
    calendar.listDays("2026-12-29", "2026-12-29", "Mars/Base"),
  ).toThrow("no time zone Mars/Base");
  expect(() => calendar.listDays("2026-12-29", "tomorrow", ZONE)).toThrow(
    "no days",
  );
  // A whole leap year is not too many days.
  expect(calendar.listDays("2028-01-01", "2028-12-31", ZONE)).toEqual([]);
});

test("all-day events are ordered by their first day, then by title", () => {
  const { calendar } = makeCalendar();
  const allDay = (title: string, startDate: string) =>
    calendar.create({
      title,
      time: { kind: "allDay", startDate, endDate: "2026-12-31" },
    });
  allDay("Trip", "2026-12-29");
  allDay("Holiday", "2026-12-31");
  allDay("Conference", "2026-12-29");
  allDay("Conference", "2026-12-29");
  calendar.create({
    title: "Breakfast",
    time: timed(at("2026-12-31", 8), at("2026-12-31", 9)),
  });
  expect(
    calendar
      .listDays("2026-12-31", "2026-12-31", ZONE)
      .map((event) => `${event.title} ${event.id}`),
  ).toEqual([
    "Conference id-3",
    "Conference id-4",
    "Trip id-1",
    "Holiday id-2",
    "Breakfast id-5",
  ]);
});

test("the timed events that overlap a time are found, but not one that only touches it", () => {
  const { calendar } = makeCalendar();
  const day = "2026-12-29";
  calendar.create({ title: "Dentist", time: timed(at(day, 14), at(day, 15)) });
  calendar.create({ title: "Gym", time: timed(at(day, 13), at(day, 14)) });
  calendar.create({ title: "Late", time: timed(at(day, 14, 30), at(day, 16)) });
  calendar.create({
    title: "Trip",
    time: { kind: "allDay", startDate: day, endDate: day },
  });
  const meeting = timed(at(day, 14), at(day, 15));
  const titles = (events: { title: string }[]) => events.map((e) => e.title);
  expect(titles(calendar.overlapping(meeting))).toEqual(["Dentist", "Late"]);
  // An event does not overlap itself, as it is moved.
  expect(titles(calendar.overlapping(meeting, "id-1"))).toEqual(["Late"]);
  // Across midnight, in another zone than the events were made in.
  const night = {
    kind: "timed",
    start: at(day, 15, 30),
    end: at("2026-12-30", 1),
    timeZone: "America/New_York",
  } as const;
  expect(titles(calendar.overlapping(night))).toEqual(["Late"]);
  expect(
    calendar.overlapping({ kind: "allDay", startDate: day, endDate: day }),
  ).toEqual([]);
});
