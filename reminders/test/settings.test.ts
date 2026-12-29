import { expect, test } from "bun:test";
import { Bench } from "viewwire/testing";
import { type Requester, Settings } from "wireos";
import declaration from "../settings.json" with { type: "json" };
import { RemindersApp } from "../src/app.tsx";
import { Reminders } from "../src/reminders.ts";
import { REMINDERS_SETTINGS } from "../src/settings.ts";
import { SqliteReminderStore } from "../src/store.ts";

/** A system channel that answers settings.get with `values`, takes
 * settings.set, and tells of each change as the service does. */
class FakeChannel implements Requester {
  private handlers: ((
    method: string,
    params: Record<string, unknown>,
  ) => void)[] = [];
  readonly set: unknown[] = [];

  constructor(private readonly values: Record<string, unknown>) {}

  async request(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<unknown> {
    if (method === "settings.set") {
      this.set.push(params);
      this.changed(String(params["key"]), params["value"]);
    }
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
  const channel = new FakeChannel(values);
  const settings = await Settings.load(channel, REMINDERS_SETTINGS);
  const reminders = new Reminders(new SqliteReminderStore(":memory:"));
  const done = reminders.create({ title: "Call Ann" });
  reminders.complete(done.id, true);
  reminders.create({ title: "Buy milk" });
  const bench = new Bench(new RemindersApp(reminders, { settings }));
  return { bench, channel };
}

test("the defaults are the declaration's", () => {
  const declared = Object.fromEntries(
    declaration.settings.map((setting) => [setting.key, setting.default]),
  );
  expect(declared).toEqual(REMINDERS_SETTINGS);
  expect(declaration.app).toBe("reminders");
});

test("completed reminders are listed if the user set it", async () => {
  const { bench, channel } = await open({ showCompleted: true });
  expect(bench.texts()).toContain("Call Ann");
  expect(bench.texts()).toContain("Hide Completed");
  channel.changed("showCompleted", false);
  bench.sync();
  expect(bench.texts()).not.toContain("Call Ann");
});

test("the button sets the user's setting, as the Settings app would", async () => {
  const { bench, channel } = await open({});
  expect(bench.texts()).not.toContain("Call Ann");
  bench.tapText("Show Completed");
  await Promise.resolve();
  bench.sync();
  expect(channel.set).toEqual([{ key: "showCompleted", value: true }]);
  expect(bench.texts()).toContain("Call Ann");
});
