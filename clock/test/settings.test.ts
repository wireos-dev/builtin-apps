import { expect, test } from "bun:test";
import { Bench } from "viewwire/testing";
import { type Requester, Settings } from "wireos";
import declaration from "../settings.json" with { type: "json" };
import { ClockApp } from "../src/app.tsx";
import { Clock } from "../src/clock.ts";
import { CLOCK_SETTINGS } from "../src/settings.ts";

/** A system channel that answers settings.get with `values`. */
class FakeChannel implements Requester {
  constructor(private readonly values: Record<string, unknown>) {}

  async request(method: string): Promise<unknown> {
    return method === "settings.get" ? { values: this.values } : {};
  }

  onEvent(): void {}
}

test("the defaults are the declaration's", () => {
  const declared = Object.fromEntries(
    declaration.settings.map((setting) => [setting.key, setting.default]),
  );
  expect(declared).toEqual(CLOCK_SETTINGS);
  expect(declaration.app).toBe("clock");
});

test("the world clocks show the seconds if the user set it", async () => {
  const settings = await Settings.load(
    new FakeChannel({ showSeconds: true }),
    CLOCK_SETTINGS,
  );
  const now = Date.parse("2026-12-31T02:00:07Z");
  const bench = new Bench(
    new ClockApp(new Clock({ now: () => now }), { settings, now: () => now }),
  );
  expect(bench.texts().some((text) => /\d:00:07/u.test(text))).toBe(true);
});
