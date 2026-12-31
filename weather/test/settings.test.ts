import { expect, test } from "bun:test";
import declaration from "../settings.json" with { type: "json" };
import { WEATHER_SETTINGS } from "../src/settings.ts";

test("the defaults are the declaration's", () => {
  const declared = Object.fromEntries(
    declaration.settings.map((setting) => [setting.key, setting.default]),
  );
  expect(declared).toEqual(WEATHER_SETTINGS);
  expect(declaration.app).toBe("weather");
});
