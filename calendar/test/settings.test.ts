import { expect, test } from "bun:test";
import { Capabilities_HourCycle } from "viewwire/protocol";
import { BENCH_CAPABILITIES, Bench } from "viewwire/testing";
import { type Requester, Settings } from "wireos";
import { instantOf } from "../../shared/src/dates.ts";
import declaration from "../settings.json" with { type: "json" };
import { CalendarApp } from "../src/calendar.tsx";
import { Calendar } from "../src/events.ts";
import { CALENDAR_SETTINGS, withSettings } from "../src/settings.ts";
import { SqliteEventStore } from "../src/store.ts";

const ZONE = "Asia/Taipei";
// Tuesday, 2026-12-29, 10:20 in Taipei.
const NOW = instantOf(
  { year: 2026, month: 12, day: 29 },
  { hour: 10, minute: 20 },
  ZONE,
);

/** A system channel that answers settings.get with `values`. */
class FakeChannel implements Requester {
  private handlers: ((
    method: string,
    params: Record<string, unknown>,
  ) => void)[] = [];

  constructor(private readonly values: Record<string, unknown>) {}

  async request(method: string): Promise<unknown> {
    return method === "settings.get" ? { values: this.values } : {};
  }

  onEvent(
    handler: (method: string, params: Record<string, unknown>) => void,
  ): void {
    this.handlers.push(handler);
  }

  changed(key: string, value: unknown): void {
    for (const handler of this.handlers) {
      handler("settings.changed", { key, value });
    }
  }
}

async function open(values: Record<string, unknown>) {
  const now = () => NOW;
  const channel = new FakeChannel(values);
  const settings = await Settings.load(channel, CALENDAR_SETTINGS);
  const calendar = new Calendar(new SqliteEventStore(":memory:"), { now });
  const bench = new Bench(
    new CalendarApp(calendar, { now, settings }),
    800,
    700,
  );
  bench.capabilities({
    ...BENCH_CAPABILITIES,
    timeZone: ZONE,
    locale: "en-US",
    firstDayOfWeek: 7,
    hourCycle: Capabilities_HourCycle.HOUR_CYCLE_12,
  });
  return { bench, calendar, channel };
}

/** The names of the days of the week, as the month shows them. */
function weekdays(bench: Bench): string[] {
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return bench.texts().filter((text) => names.includes(text));
}

test("the defaults are the declaration's", () => {
  const declared = Object.fromEntries(
    declaration.settings.map((setting) => [setting.key, setting.default]),
  );
  expect(declared).toEqual(CALENDAR_SETTINGS);
  expect(declaration.app).toBe("calendar");
});

test("what the user set takes the place of what the region says", () => {
  const region = { firstDayOfWeek: 7, hourCycle: 12 as const, locale: "en-US" };
  expect(
    withSettings(region, { firstDayOfWeek: "region", hourCycle: "region" }),
  ).toEqual(region);
  expect(
    withSettings(region, { firstDayOfWeek: "monday", hourCycle: "24" }),
  ).toEqual({
    ...region,
    firstDayOfWeek: 1,
    hourCycle: 24,
  });
  expect(
    withSettings({}, { firstDayOfWeek: "saturday", hourCycle: "12" }),
  ).toEqual({
    firstDayOfWeek: 6,
    hourCycle: 12,
  });
});

test("weeks start on the day the user set, and follow a change", async () => {
  const { bench, channel } = await open({ firstDayOfWeek: "monday" });
  expect(weekdays(bench)).toEqual([
    "Mon",
    "Tue",
    "Wed",
    "Thu",
    "Fri",
    "Sat",
    "Sun",
  ]);
  channel.changed("firstDayOfWeek", "region");
  bench.sync();
  expect(weekdays(bench)).toEqual([
    "Sun",
    "Mon",
    "Tue",
    "Wed",
    "Thu",
    "Fri",
    "Sat",
  ]);
});

test("times are of 24 hours when the user set it, whatever the region", async () => {
  const { bench, calendar } = await open({ hourCycle: "24" });
  calendar.create({
    title: "Lunch",
    time: {
      kind: "timed",
      start: instantOf(
        { year: 2026, month: 12, day: 29 },
        { hour: 13, minute: 0 },
        ZONE,
      ),
      end: instantOf(
        { year: 2026, month: 12, day: 29 },
        { hour: 14, minute: 0 },
        ZONE,
      ),
      timeZone: ZONE,
    },
  });
  bench.sync();
  expect(bench.texts()).toContain("13:00 Lunch");
});

test("a new event lasts as long as the user set", async () => {
  const { bench, calendar } = await open({ eventMinutes: 30 });
  bench.tapText("+");
  bench.typeInto("Title", "Call");
  bench.submit();
  const [event] = calendar.listDays("2026-12-29", "2026-12-29", ZONE);
  const start = instantOf(
    { year: 2026, month: 12, day: 29 },
    { hour: 11, minute: 0 },
    ZONE,
  );
  expect(event?.time).toMatchObject({
    kind: "timed",
    start,
    end: start + 30 * 60_000,
  });
});
