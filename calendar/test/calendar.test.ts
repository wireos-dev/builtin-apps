import { expect, test } from "bun:test";
import { GLOSS_LENS_STRENGTH, SHINE_PERIOD_MS, SHINE_SWEEP_MS } from "viewwire";
import { Capabilities_HourCycle } from "viewwire/protocol";
import { BENCH_CAPABILITIES, Bench } from "viewwire/testing";
import { PROTOCOL_VERSION } from "wireos/mcp";
import { Questions } from "../../shared/src/confirm.ts";
import { instantOf } from "../../shared/src/dates.ts";
import { formatTime } from "../../shared/src/region.ts";
import {
  CREATE_SHINE_DELAY_MS,
  CalendarApp,
  HOUR_HEIGHT,
  layOut,
} from "../src/calendar.tsx";
import { Calendar } from "../src/events.ts";
import { SqliteEventStore } from "../src/store.ts";
import { calendarTools } from "../src/tools.ts";

const ZONE = "Asia/Taipei";
const MCP_META = {
  "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
};
// Tuesday, 2026-12-29, 10:20 in Taipei.
const NOW = instantOf(
  { year: 2026, month: 12, day: 29 },
  { hour: 10, minute: 20 },
  ZONE,
);

function open(
  zone = ZONE,
  now = () => NOW,
): { bench: Bench; calendar: Calendar } {
  const calendar = new Calendar(new SqliteEventStore(":memory:"), { now });
  const bench = new Bench(new CalendarApp(calendar, { now }), 800, 700);
  bench.capabilities({
    ...BENCH_CAPABILITIES,
    timeZone: zone,
    locale: "en-US",
    firstDayOfWeek: 7,
    hourCycle: Capabilities_HourCycle.HOUR_CYCLE_12,
  });
  return { bench, calendar };
}

const at = (day: number, hour: number, minute = 0) =>
  instantOf({ year: 2026, month: 12, day }, { hour, minute }, ZONE);

test("it starts on this month, with nothing in it", () => {
  const { bench } = open();
  const texts = bench.texts();
  expect(texts).toContain("December 2026");
  // Weeks start on Sunday in the US: November 29 to January 9.
  const days = texts.slice(texts.indexOf("Sun"), texts.indexOf("Sat") + 1);
  expect(days).toEqual(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  expect(
    texts.slice(texts.indexOf("Sat") + 1, texts.indexOf("Sat") + 3),
  ).toEqual(["29", "30"]);
  expect(texts.at(-1)).toBe("9");
});

test("the button that makes an event is the one under glass", () => {
  const { bench } = open();
  const glass = bench.display
    .offscreens(bench.now)
    .filter((one) => one.lens === GLOSS_LENS_STRENGTH);
  expect(glass.length).toBe(1);
  const [x, y, width, height] = bench.rectOf("+");
  const [left, top, right, bottom] = glass[0]?.rect ?? [];
  expect(x).toBeGreaterThanOrEqual(left ?? NaN);
  expect(y).toBeGreaterThanOrEqual(top ?? NaN);
  expect(x + width).toBeLessThanOrEqual((left ?? NaN) + (right ?? NaN));
  expect(y + height).toBeLessThanOrEqual((top ?? NaN) + (bottom ?? NaN));
});

test("the band of light crosses the button under glass after its delay", () => {
  const { bench } = open();
  /** Where the glass's band is across the button at `time`. */
  const band = (time: number): number => {
    bench.now = time;
    const [shine] = bench
      .draw()
      .filter((one) => one.blend === "add" && one.stops === 5);
    return shine?.shape?.start?.[0] ?? NaN;
  };
  const start = SHINE_PERIOD_MS * Math.ceil(bench.now / SHINE_PERIOD_MS);
  // Out of sight before its delay, and on the button halfway through.
  expect(band(start + CREATE_SHINE_DELAY_MS - 1)).toBeGreaterThan(1);
  const middle = band(start + CREATE_SHINE_DELAY_MS + SHINE_SWEEP_MS / 2);
  expect(middle).toBeGreaterThan(-0.5);
  expect(middle).toBeLessThan(1);
});

test("a new event is made in the sheet and shown on its day", () => {
  const { bench, calendar } = open();
  bench.tapText("+");
  expect(bench.texts()).toContain("New Event");
  bench.typeInto("Title", "Lunch with Ann");
  bench.submit();
  expect(bench.texts()).not.toContain("New Event");
  const [event] = calendar.listDays("2026-12-29", "2026-12-29", ZONE);
  // An hour from the next whole hour.
  expect(event).toMatchObject({
    title: "Lunch with Ann",
    time: { kind: "timed", start: at(29, 11), end: at(29, 12), timeZone: ZONE },
  });
  expect(bench.texts()).toContain(
    "11:00\u202fAM Lunch with Ann".replace("\u202f", spaceBeforeAm()),
  );
});

/** The space ICU puts before AM. */
function spaceBeforeAm(): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone: "UTC" })
    .format(0)
    .replace(/^\d+(\s)AM$/u, "$1");
}

test("the sheet's pickers step the times, and the end follows the start", () => {
  const { bench, calendar } = open();
  bench.tapText("+");
  const arrows = () => bench.texts().filter((text) => text === "›");
  expect(arrows().length).toBe(1 + 4);
  // The second "›" is the start's day, the third its time.
  tapNth(bench, "›", 1);
  tapNth(bench, "›", 2);
  tapNth(bench, "›", 4);
  bench.tapText("Save");
  const [event] = calendar.listDays("2026-12-30", "2026-12-30", ZONE);
  expect(event?.title).toBe("New Event");
  expect(event?.time).toMatchObject({
    start: at(30, 11, 15),
    end: at(30, 12, 30),
  });
});

function tapNth(bench: Bench, text: string, index: number): void {
  const found = bench
    .draw()
    .filter((one) => one.kind === "text" && one.text === text)[index];
  if (!found?.rect) {
    throw new Error(`no ${text} #${index}`);
  }
  const [x, y, width, height] = found.rect;
  bench.tap(x + width / 2, y + height / 2);
}

/** Taps 100 to the right of `text`, in the hour the label `text` is
 * the time of. */
function tapRightOf(bench: Bench, text: string, index = 0): void {
  const found = bench
    .draw()
    .filter((one) => one.kind === "text" && one.text === text)[index];
  if (!found?.rect) {
    throw new Error(`no ${text} #${index}`);
  }
  const [x, y, width] = found.rect;
  bench.tap(x + width + 100, y + 10);
}

test("an all-day event spans its days", () => {
  const { bench, calendar } = open();
  bench.tapText("+");
  bench.typeInto("Title", "Trip");
  // The whole row turns it on.
  bench.tapText("All-day");
  // Without times, the third "›" is the end's day.
  tapNth(bench, "›", 2);
  bench.tapText("Save");
  expect(calendar.listDays("2026-12-29", "2026-12-29", ZONE)[0]?.time).toEqual({
    kind: "allDay",
    startDate: "2026-12-29",
    endDate: "2026-12-30",
  });
  expect(bench.texts().filter((text) => text === "Trip").length).toBe(2);
});

test("a day shows its hours and events, which open in the sheet", () => {
  const { bench, calendar } = open();
  calendar.create({
    title: "Standup",
    time: {
      kind: "timed",
      start: at(30, 9),
      end: at(30, 9, 30),
      timeZone: ZONE,
    },
  });
  // The first 30 is November's.
  tapNth(bench, "30", 1);
  const texts = bench.texts();
  expect(texts).toContain("Wednesday, December 30");
  expect(texts).toContain("Standup");
  bench.tapText("Standup");
  expect(bench.texts()).toContain("Edit Event");
  expect(bench.field("Standup")).toBeDefined();
  bench.tapText("Delete Event");
  expect(calendar.listDays("2026-12-30", "2026-12-30", ZONE)).toEqual([]);
  bench.tapText("Month");
  expect(bench.texts()).toContain("December 2026");
});

test("months and days are stepped through, and Today comes back", () => {
  const { bench } = open();
  tapNth(bench, "›", 0);
  expect(bench.texts()).toContain("January 2027");
  bench.tapText("Today");
  expect(bench.texts()).toContain("December 2026");
  tapNth(bench, "29", 1);
  tapNth(bench, "‹", 0);
  expect(bench.texts()).toContain("Monday, December 28");
});

test("events made elsewhere are shown at once", () => {
  const { bench, calendar } = open();
  calendar.create({
    title: "Made by an agent",
    time: { kind: "allDay", startDate: "2026-12-31", endDate: "2026-12-31" },
  });
  bench.sync();
  expect(bench.texts()).toContain("Made by an agent");
});

test("the day is the user's, where the user is", () => {
  // 10:20 in Taipei is 18:20 the day before in Los Angeles.
  const { bench } = open("America/Los_Angeles");
  bench.tapText("Today");
  bench.tapText("28");
  expect(bench.texts()).toContain("Monday, December 28");
});

test("overlapping events are put side by side", () => {
  const lanes = layOut([
    { top: 0, bottom: 60 },
    { top: 30, bottom: 90 },
    { top: 60, bottom: 120 },
    { top: 200, bottom: 230 },
  ]).map(({ item, lane, lanes }) => [item.top, lane, lanes]);
  expect(lanes).toEqual([
    [0, 0, 2],
    [30, 1, 2],
    [60, 0, 2],
    [200, 0, 1],
  ]);
});

test("an all-day event is edited from its day, and can be given times", () => {
  const { bench, calendar } = open();
  const trip = calendar.create({
    title: "Trip",
    time: { kind: "allDay", startDate: "2026-12-30", endDate: "2026-12-31" },
  });
  tapNth(bench, "30", 1);
  // All-day events are listed above the hours.
  const [, tripTop] = bench.rectOf(" Trip");
  const [, firstHourTop] = bench.rectOf(time(9));
  expect(tripTop).toBeLessThan(firstHourTop);
  bench.tapText(" Trip");
  expect(bench.texts()).toContain("Edit Event");
  // Without times the sheet has a day picker for each end and no clock.
  const arrows = () => bench.texts().filter((text) => text === "›").length;
  expect(arrows()).toBe(1 + 2);
  bench.tapText("All-day");
  // Turned off, it starts at 9:00 on its first day and ends at 10:00 on
  // its last.
  expect(arrows()).toBe(1 + 4);
  expect(bench.texts()).toContain("Wed, Dec 30");
  expect(bench.texts()).toContain("Thu, Dec 31");
  bench.tapText("Save");
  expect(calendar.get(trip.id)).toMatchObject({
    title: "Trip",
    time: { kind: "timed", start: at(30, 9), end: at(31, 10), timeZone: ZONE },
  });
});

/** An hour on the clock as the US writes it, with ICU's space. */
function time(hour: number): string {
  return `${((hour + 11) % 12) + 1}:00${spaceBeforeAm()}${hour < 12 ? "AM" : "PM"}`;
}

test("an edit that is cancelled leaves the event as it was", () => {
  const { bench, calendar } = open();
  const standup = calendar.create({
    title: "Standup",
    time: {
      kind: "timed",
      start: at(29, 9),
      end: at(29, 9, 30),
      timeZone: ZONE,
    },
  });
  tapNth(bench, "29", 1);
  bench.tapText("Standup");
  bench.typeInto("Standup", "Retro");
  tapNth(bench, "›", 2);
  // A tap inside the sheet, not on a control, keeps it open.
  bench.tapText("Starts");
  expect(bench.texts()).toContain("Edit Event");
  bench.tapText("Cancel");
  expect(bench.texts()).not.toContain("Edit Event");
  expect(calendar.get(standup.id)).toEqual(standup);
  // So does a tap on the dimmed day around the sheet.
  bench.tapText("Standup");
  bench.typeInto("Standup", "Retro");
  bench.tap(20, 680);
  expect(bench.texts()).not.toContain("Edit Event");
  expect(calendar.get(standup.id)).toEqual(standup);
});

test("a title that is too long is refused, and the sheet says why", () => {
  const { bench, calendar } = open();
  bench.tapText("+");
  bench.typeInto("Title", "x".repeat(1025));
  bench.tapText("Save");
  expect(bench.texts()).toContain("New Event");
  expect(bench.texts()).toContain("a title is text of at most 1024 characters");
  expect(calendar.listDays("2026-12-29", "2026-12-29", ZONE)).toEqual([]);
  // Any change clears the error, and a shorter title is saved.
  bench.typeInto("x".repeat(1025), "x".repeat(1024));
  expect(bench.texts()).not.toContain(
    "a title is text of at most 1024 characters",
  );
  bench.tapText("Save");
  expect(bench.texts()).not.toContain("New Event");
  expect(calendar.listDays("2026-12-29", "2026-12-29", ZONE).length).toBe(1);
});

test("an event made on another day starts at 9:00, or at the hour tapped", () => {
  const { bench, calendar } = open();
  tapNth(bench, "31", 0);
  expect(bench.texts()).toContain("Thursday, December 31");
  bench.tapText("+");
  bench.tapText("Save");
  tapRightOf(bench, time(15));
  expect(bench.texts()).toContain("New Event");
  bench.tapText("Save");
  expect(
    calendar
      .listDays("2026-12-31", "2026-12-31", ZONE)
      .map((event) => (event.time as { start: number }).start),
  ).toEqual([at(31, 9), at(31, 15)]);
});

test("a day with more events than fit says how many more it has", () => {
  const { bench, calendar } = open();
  for (const title of ["One", "Two", "Three", "Four", "Five", "Six"]) {
    calendar.create({
      title,
      time: { kind: "allDay", startDate: "2026-12-31", endDate: "2026-12-31" },
    });
  }
  bench.sync();
  // A cell of a month 700 points tall has room for three lines: two
  // events and the count of the rest.
  expect(bench.texts()).toContain("+4 more");
  expect(bench.texts()).toContain("Five");
  expect(bench.texts()).not.toContain("Six");
  // A taller screen has room for them all.
  bench.resize(800, 1200);
  expect(bench.texts()).not.toContain("+4 more");
  expect(bench.texts()).toContain("Six");
});

test("at midnight the calendar moves on to the new day", () => {
  let now = at(31, 23, 59);
  const { bench } = open(ZONE, () => now);
  expect(bench.tickInterval()).toBe(30_000);
  expect(bench.texts()).toContain("December 2026");
  now = at(31, 23, 59) + 60_000;
  bench.tick();
  expect(bench.texts()).toContain("January 2027");
  // Once the user has gone to another month it stays there.
  tapNth(bench, "‹", 0);
  now += 86_400_000;
  bench.tick();
  expect(bench.texts()).toContain("December 2026");
});

test("Today in a day shows the hour it is now", () => {
  const { bench } = open();
  tapNth(bench, "31", 0);
  // A day opens with 7:00 at the top, so that 8:00 shows below it.
  const [, before] = bench.rectOf(time(10));
  bench.tapText("Today");
  expect(bench.texts()).toContain("Tuesday, December 29");
  // Today opens with the hour before 10:20 at the top: two hours on.
  const [, after] = bench.rectOf(time(10));
  expect(before - after).toBeCloseTo(2 * HOUR_HEIGHT);
});

/** The center of the drawn text `text`, the `index`th of them. */
function centerOf(bench: Bench, text: string, index = 0): [number, number] {
  const found = bench
    .draw()
    .filter((one) => one.kind === "text" && one.text === text)[index];
  if (!found?.rect) {
    throw new Error(`no ${text} #${index}`);
  }
  const [x, y, width, height] = found.rect;
  return [x + width / 2, y + height / 2];
}

test("a week shows its seven days, each in a column under its name", () => {
  const { bench } = open();
  bench.tapText("Week");
  const texts = bench.texts();
  expect(texts).toContain("December 2026");
  // The week of Tuesday the 29th, from Sunday the 27th to Saturday the
  // 2nd of January.
  const start = texts.indexOf("Sun");
  expect(texts.slice(start, start + 14)).toEqual([
    ...["Sun", "27", "Mon", "28", "Tue", "29", "Wed", "30"],
    ...["Thu", "31", "Fri", "1", "Sat", "2"],
  ]);
  // Each number under its name, one column apart, left to right.
  const columns = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
    (name) => centerOf(bench, name)[0],
  );
  const numbers = ["27", "28", "29", "30", "31", "1", "2"].map(
    (number) => centerOf(bench, number)[0],
  );
  numbers.forEach((x, index) => expect(x).toBeCloseTo(columns[index] ?? 0, 0));
  const gaps = columns.slice(1).map((x, index) => x - (columns[index] ?? 0));
  for (const gap of gaps) {
    expect(gap).toBeCloseTo(gaps[0] ?? 0, 0);
  }
});

test("a week's events are in their days' columns, all-day ones on top", () => {
  const { bench, calendar } = open();
  calendar.create({
    title: "Standup",
    time: { kind: "timed", start: at(30, 9), end: at(30, 10), timeZone: ZONE },
  });
  calendar.create({
    title: "Trip",
    time: { kind: "allDay", startDate: "2026-12-31", endDate: "2027-01-01" },
  });
  bench.tapText("Week");
  const [wednesday] = centerOf(bench, "Wed");
  const [thursday] = centerOf(bench, "Thu");
  const [friday] = centerOf(bench, "Fri");
  const half = (thursday - wednesday) / 2;
  // The timed event is in Wednesday's column, at its hour.
  const [standupX, standupY] = centerOf(bench, "Standup");
  expect(Math.abs(standupX - wednesday)).toBeLessThan(half);
  const [, nine] = centerOf(bench, time(9));
  const [, ten] = centerOf(bench, time(10));
  expect(standupY).toBeGreaterThan(nine - HOUR_HEIGHT / 2);
  expect(standupY).toBeLessThan(ten);
  // The all-day event is on each of its days, above the hours.
  const trips = [0, 1].map((index) => centerOf(bench, " Trip", index));
  expect(
    trips.map(
      ([x]) => Math.abs(x - thursday) < half || Math.abs(x - friday) < half,
    ),
  ).toEqual([true, true]);
  expect(Math.max(...trips.map(([, y]) => y))).toBeLessThan(nine);
  // Either opens in the sheet.
  bench.tapText("Standup");
  expect(bench.texts()).toContain("Edit Event");
  bench.tapText("Cancel");
  tapNth(bench, " Trip", 1);
  expect(bench.texts()).toContain("Edit Event");
});

test("a tap on an hour of a week makes an event on that day, then", () => {
  const { bench, calendar } = open();
  bench.tapText("Week");
  const [thursday] = centerOf(bench, "Thu");
  const [, three] = centerOf(bench, time(15));
  bench.tap(thursday, three + 10);
  expect(bench.texts()).toContain("New Event");
  bench.tapText("Save");
  expect(
    calendar
      .listDays("2026-12-31", "2026-12-31", ZONE)
      .map((event) => (event.time as { start: number }).start),
  ).toEqual([at(31, 15)]);
});

test("weeks are stepped through, and a day's name opens the day", () => {
  const { bench } = open();
  bench.tapText("Week");
  bench.tapText("\u203a");
  // January 3 to 9, 2027.
  expect(bench.texts()).toContain("January 2027");
  expect(bench.texts()).toContain("9");
  expect(bench.texts()).not.toContain("29");
  tapNth(bench, "\u2039", 0);
  tapNth(bench, "\u2039", 0);
  expect(bench.texts()).toContain("20");
  bench.tapText("Today");
  expect(bench.texts()).toContain("29");
  bench.tapText("Fri");
  expect(bench.texts()).toContain("Friday, January 1");
  // The day steps by one, and the modes keep the day.
  bench.tapText("\u203a");
  expect(bench.texts()).toContain("Saturday, January 2");
  bench.tapText("Month");
  expect(bench.texts()).toContain("January 2027");
  bench.tapText("Week");
  expect(bench.texts()).toContain("2");
  expect(bench.texts()).toContain("27");
});

test("the time now is a red line across today's column only", () => {
  const { bench } = open();
  bench.tapText("Week");
  const [monday] = centerOf(bench, "Mon");
  const [tuesday] = centerOf(bench, "Tue");
  const [wednesday] = centerOf(bench, "Wed");
  const lines = bench.draw().filter((one) => {
    const [red, green] = one.color ?? [];
    return (
      one.kind === "fill" &&
      red === 1 &&
      green !== undefined &&
      green < 0.3 &&
      one.rect?.[3] === 2
    );
  });
  expect(lines.length).toBe(1);
  const [x, , width] = lines[0]?.rect ?? [0, 0, 0];
  expect(x).toBeGreaterThan((monday + tuesday) / 2 - 8);
  expect(x + width).toBeLessThan((tuesday + wednesday) / 2 + 2);
});

/** A time as the calendar shows it, such as 9:15 AM. */
function clock(hour: number, minute: number): string {
  const text = time(hour);
  return text.replace(":00", `:${String(minute).padStart(2, "0")}`);
}

/** The top of `hour` where the hours are drawn now. */
function hourTop(bench: Bench, hour: number): number {
  // An hour's time is drawn at its top.
  return bench.rectOf(time(hour))[1];
}

/** Presses at `from`, holds it still until the long press is over, and
 * drags to each of `to`, without releasing. */
function holdAndDrag(
  bench: Bench,
  from: readonly [number, number],
  ...to: (readonly [number, number])[]
): void {
  bench.pointer("down", ...from);
  bench.now += 500;
  bench.expire();
  for (const point of to) {
    bench.now += 50;
    bench.pointer("move", ...point);
  }
}

/** The start and end of each event on December `day`. */
function timesOn(calendar: Calendar, day: number): [number, number][] {
  const date = `2026-12-${day}`;
  return calendar
    .listDays(date, date, ZONE)
    .map(({ time }) => [
      (time as { start: number }).start,
      (time as { end: number }).end,
    ]);
}

test("a long press on a day's hours and a drag select the hours of an event", () => {
  const { bench, calendar } = open();
  tapNth(bench, "31", 0);
  const nine = hourTop(bench, 9);
  // From 9:25, in the quarter from 9:15, to 10:40, in the one to 10:45.
  holdAndDrag(
    bench,
    [400, nine + 20],
    [400, nine + HOUR_HEIGHT],
    [400, nine + 1.7 * HOUR_HEIGHT],
  );
  expect(bench.texts()).toContain(`${clock(9, 15)} \u2013 ${clock(10, 45)}`);
  // The hours stayed where they were.
  expect(hourTop(bench, 9)).toBe(nine);
  expect(bench.texts()).not.toContain("New Event");
  bench.pointer("up", 400, nine + 1.7 * HOUR_HEIGHT);
  expect(bench.texts()).toContain("New Event");
  expect(bench.texts()).toContain(clock(9, 15));
  expect(bench.texts()).toContain(clock(10, 45));
  bench.tapText("Save");
  expect(timesOn(calendar, 31)).toEqual([[at(31, 9, 15), at(31, 10, 45)]]);
  // The hours scroll again.
  bench.drag([400, nine + 200], [400, nine + 100]);
  expect(hourTop(bench, 9)).toBeCloseTo(nine - 100, 0);
});

test("hours are selected upward too, and back over the press", () => {
  const { bench, calendar } = open();
  tapNth(bench, "31", 0);
  const nine = hourTop(bench, 9);
  // From 11:40 up to 10:05, then back down to 10:50.
  holdAndDrag(
    bench,
    [400, nine + (2 + 40 / 60) * HOUR_HEIGHT],
    [400, nine + (1 + 5 / 60) * HOUR_HEIGHT],
  );
  expect(bench.texts()).toContain(`${clock(10, 0)} \u2013 ${clock(11, 45)}`);
  bench.now += 50;
  bench.pointer("move", 400, nine + (1 + 50 / 60) * HOUR_HEIGHT);
  expect(bench.texts()).toContain(`${clock(10, 45)} \u2013 ${clock(11, 45)}`);
  bench.pointer("up", 400, nine + (1 + 50 / 60) * HOUR_HEIGHT);
  bench.tapText("Save");
  expect(timesOn(calendar, 31)).toEqual([[at(31, 10, 45), at(31, 11, 45)]]);
});

test("a long press without a drag selects its quarter of an hour", () => {
  const { bench, calendar } = open();
  tapNth(bench, "31", 0);
  const nine = hourTop(bench, 9);
  holdAndDrag(bench, [400, nine + 28]);
  expect(bench.texts()).toContain(`${clock(9, 30)} \u2013 ${clock(9, 45)}`);
  bench.pointer("up", 400, nine + 28);
  bench.tapText("Save");
  expect(timesOn(calendar, 31)).toEqual([[at(31, 9, 30), at(31, 9, 45)]]);
});

test("a quick drag on the hours scrolls them, and a tap makes an hour", () => {
  const { bench, calendar } = open();
  tapNth(bench, "31", 0);
  const nine = hourTop(bench, 9);
  // Dragged at once, as a finger scrolls: nothing is selected, even once
  // the long press would have been over.
  bench.drag([400, nine + 200], [400, nine + 100]);
  bench.expire();
  expect(hourTop(bench, 9)).toBeCloseTo(nine - 100, 0);
  expect(bench.texts()).not.toContain("New Event");
  expect(bench.texts().some((text) => text.includes("\u2013"))).toBe(false);
  // A tap at 15:40 makes an event from 15:00 to 16:00, and the timer of
  // its press, which fires after, changes nothing.
  bench.tap(400, hourTop(bench, 15) + 32);
  bench.expire();
  expect(bench.texts()).toContain("New Event");
  bench.tapText("Save");
  expect(timesOn(calendar, 31)).toEqual([[at(31, 15), at(31, 16)]]);
});

test("in a week, a selection stays in its day, and ends at midnight", () => {
  const { bench, calendar } = open();
  const newYear = (hour: number) =>
    instantOf({ year: 2027, month: 1, day: 1 }, { hour, minute: 0 }, ZONE);
  calendar.create({
    title: "Review",
    time: {
      kind: "timed",
      start: newYear(15),
      end: newYear(17),
      timeZone: ZONE,
    },
  });
  bench.tapText("Week");
  const [thursday] = centerOf(bench, "Thu");
  const [friday] = centerOf(bench, "Fri");
  const three = hourTop(bench, 15);
  // Over to Friday's column, and its event, the times still follow the
  // pointer down Thursday's.
  holdAndDrag(bench, [thursday, three + 5], [friday, three + 100]);
  const range = `${clock(15, 0)} \u2013 ${clock(17, 15)}`;
  expect(bench.texts()).toContain(range);
  const [left] = bench.rectOf(range);
  const half = (friday - thursday) / 2;
  expect(left).toBeGreaterThan(thursday - half);
  expect(left).toBeLessThan(thursday);
  // Far below the hours, it ends at the end of the day.
  bench.now += 50;
  bench.pointer("move", friday, 5000);
  expect(bench.texts()).toContain(`${clock(15, 0)} \u2013 ${clock(0, 0)}`);
  bench.pointer("up", friday, 5000);
  bench.tapText("Save");
  expect(timesOn(calendar, 31)).toEqual([[at(31, 15), newYear(0)]]);
});

/** The color of what is filled under the text `text`, as of a button. */
function fillUnder(bench: Bench, text: string): number[] | undefined {
  const drawn = bench.draw();
  const [x, y, width, height] = bench.rectOf(text);
  const [cx, cy] = [x + width / 2, y + height / 2];
  const index = drawn.findIndex(
    (one) => one.kind === "text" && one.text === text,
  );
  return drawn
    .slice(0, index)
    .reverse()
    .find(
      ({ kind, rect: [left, top, w, h] = [0, 0, 0, 0] }) =>
        kind === "fill" &&
        cx >= left &&
        cx <= left + w &&
        cy >= top &&
        cy <= top + h,
    )?.color;
}

test("an agent's change is asked of the user first, over the calendar", async () => {
  const questions = new Questions();
  const now = () => NOW;
  const calendar = new Calendar(new SqliteEventStore(":memory:"), { now });
  const app = new CalendarApp(calendar, { now, questions });
  const bench = new Bench(app, 800, 700);
  bench.capabilities({
    ...BENCH_CAPABILITIES,
    timeZone: ZONE,
    locale: "en-US",
    hourCycle: Capabilities_HourCycle.HOUR_CYCLE_12,
  });
  const tools = calendarTools(calendar, "0.9.0", {
    confirm: questions.ask,
    region: () => app.userRegion,
    // The app's clock, so that the question's day is of this year
    // whatever the machine's date is.
    now,
  });
  const call = (name: string, args: Record<string, unknown>) =>
    tools.handle({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args, _meta: MCP_META },
    }) as Promise<{ result: { isError: boolean } }>;
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

  const made = call("create_event", {
    title: "Lunch with Amy",
    start: "2026-12-31T12:00:00+08:00",
    timeZone: ZONE,
  });
  await settled();
  bench.sync();
  const texts = bench.texts();
  expect(texts).toContain("Add this event?");
  expect(texts).toContain("Lunch with Amy");
  const noon = formatTime({ hour: 12, minute: 0 }, app.userRegion);
  const one = formatTime({ hour: 13, minute: 0 }, app.userRegion);
  expect(texts).toContain(`Thu, Dec 31, ${noon} – ${one}`);
  // A tap beside the card answers nothing.
  bench.tap(10, 690);
  expect(bench.texts()).toContain("Add this event?");
  expect(calendar.search("Lunch")).toEqual([]);
  bench.tapText("Add");
  expect((await made).result.isError).toBe(false);
  bench.sync();
  expect(bench.texts()).not.toContain("Add this event?");
  expect(calendar.search("Lunch")).toHaveLength(1);

  const [event] = calendar.search("Lunch");
  const deleted = call("delete_event", { id: event?.id });
  await settled();
  bench.sync();
  expect(bench.texts()).toContain("Delete this event?");
  const [red, green] = fillUnder(bench, "Delete") ?? [];
  expect(red).toBeGreaterThan((green ?? 1) * 2);
  bench.tapText("Cancel");
  expect((await deleted).result.isError).toBe(true);
  bench.sync();
  expect(bench.texts()).not.toContain("Delete this event?");
  expect(calendar.search("Lunch")).toHaveLength(1);
});

test("on a phone held upright the header has two rows, all on the screen", () => {
  const { bench } = open();
  // Playwright's iPhone 13, 390 by 844 logical pixels.
  bench.resize(390, 844);
  bench.sync();
  const drawn = (text: string) => {
    const found = bench.display
      .draw(bench.now)
      .filter((one) => one.kind === "text" && one.text === text);
    expect(found.length).toBeGreaterThan(0);
    const [x, y, width, height] = found[0]?.rect ?? [NaN, NaN, NaN, NaN];
    return { x, y, right: x + width, middle: y + height / 2 };
  };
  const buttons = ["Day", "Week", "Month", "Today", "+", "‹", "›"];
  for (const text of buttons) {
    const { x, right } = drawn(text);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(390);
  }
  // The modes, Today, and + are in the first row; the title, ‹, and ›
  // in the second.
  const first = drawn("Day").middle;
  expect(drawn("+").middle).toBeCloseTo(first, 0);
  expect(drawn("Today").middle).toBeCloseTo(first, 0);
  const second = drawn("‹").middle;
  expect(second).toBeGreaterThan(first + 20);
  expect(drawn("›").middle).toBeCloseTo(second, 0);
  expect(drawn("December 2026").right).toBeLessThan(drawn("‹").x);
  // A wide screen keeps them in one row.
  bench.resize(800, 700);
  bench.sync();
  expect(drawn("‹").middle).toBeCloseTo(drawn("Day").middle, 0);
});
