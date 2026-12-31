import { expect, test } from "bun:test";
import { Capabilities_HourCycle } from "viewwire/protocol";
import { BENCH_CAPABILITIES, Bench } from "viewwire/testing";
import { Settings } from "wireos";
import { breakLines } from "../../shared/src/lines.tsx";
import { ATTRIBUTION, NO_LOCATION, WeatherApp } from "../src/app.tsx";
import { WEATHER_SETTINGS } from "../src/settings.ts";
import { FORECAST_HOST, Weather, glyphOf } from "../src/weather.ts";
import forecast from "./forecast.json" with { type: "json" };
import places from "./places.json" with { type: "json" };

/** Lets what waits on promises run. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

function open(
  options: { locale?: string; offline?: boolean; width?: number } = {},
) {
  const network = { up: options.offline !== true };
  const weather = new Weather(async (url) => {
    if (!network.up) {
      throw new Error("api.open-meteo.com could not be reached");
    }
    return new URL(url).host === FORECAST_HOST ? forecast : places;
  });
  const settings = Settings.local(WEATHER_SETTINGS);
  const bench = new Bench(new WeatherApp(weather, { settings }), options.width);
  bench.capabilities({
    ...BENCH_CAPABILITIES,
    timeZone: "America/Los_Angeles",
    locale: options.locale ?? "en-US",
    hourCycle: Capabilities_HourCycle.HOUR_CYCLE_12,
  });
  return { bench, weather, network, settings };
}

test("the default place's weather is fetched and shown, with its source", async () => {
  const { bench } = open();
  expect(bench.texts()).toContain("Getting the weather in San Francisco…");
  await settled();
  bench.sync();
  const texts = bench.texts();
  expect(texts).toContain(NO_LOCATION);
  // 9.9 °C, in Fahrenheit where the display is in the US.
  expect(texts).toContain("50°");
  expect(texts).toContain("Clear");
  expect(texts).toContain("Now");
  expect(texts).toContain("7-DAY FORECAST");
  expect(texts).toContain(ATTRIBUTION);
});

test("Celsius is shown where the language says so", async () => {
  const { bench } = open({ locale: "en-GB" });
  await settled();
  bench.sync();
  expect(bench.texts()).toContain("10°");
});

test("the hours after sunset show the night's glyph, as the weather now does", async () => {
  const { bench } = open();
  await settled();
  bench.sync();
  // Clear at 19:00 and after, in the dark: the card and the next hours.
  const night = bench.texts().filter((text) => text === glyphOf(0, false));
  expect(night.length).toBeGreaterThan(1);
  expect(bench.texts()).not.toContain(glyphOf(0, true));
});

test("a failed fetch says why, keeps nothing hidden, and is tried again", async () => {
  const { bench, network } = open({ offline: true });
  await settled();
  bench.sync();
  expect(bench.texts()).toContain(
    "Could not get the weather: api.open-meteo.com could not be reached",
  );
  network.up = true;
  bench.tapText("Try Again");
  await settled();
  bench.sync();
  expect(bench.texts()).toContain("Clear");
  expect(bench.texts().some((text) => text.startsWith("Could not"))).toBe(
    false,
  );
});

test("a city is searched for, added, shown, and removed", async () => {
  const { bench, weather } = open();
  await settled();
  bench.typeInto("Search for a City", "Taipei");
  bench.submit();
  expect(bench.texts()).toContain("Searching…");
  await settled();
  bench.sync();
  bench.tapText("Taipei, Taiwan");
  await settled();
  bench.sync();
  expect(weather.places().map((place) => place.name)).toEqual([
    "San Francisco",
    "Taipei",
  ]);
  expect(bench.texts()).not.toContain(NO_LOCATION);
  // The button is below the week, past the bench's screen.
  bench.resize(800, 1600);
  bench.tapText("Remove Taipei");
  expect(weather.places().length).toBe(1);
});

test("on a phone the source is above Remove, and the buttons are 44 points or more", async () => {
  // An iPhone held upright.
  const { bench } = open({ width: 390 });
  await settled();
  bench.sync();
  const [, attributionY, , attributionHeight] = bench.rectOf(ATTRIBUTION);
  const [, removeY, , removeHeight] = bench.rectOf("Remove San Francisco");
  expect(removeY).toBeGreaterThanOrEqual(attributionY + attributionHeight);
  // The least touch target of Apple's Human Interface Guidelines, as
  // TOUCH_PADDING in shared/src/touch.ts says.
  expect(removeHeight).toBeGreaterThanOrEqual(44);
  expect(bench.rectOf("San Francisco")[3]).toBeGreaterThanOrEqual(44);
});

test("on a phone what is too long for a line is broken into lines", async () => {
  const { bench } = open({ width: 390, offline: true });
  await settled();
  bench.sync();
  const failure = breakLines(
    "Could not get the weather: api.open-meteo.com could not be reached",
    390 - 2 * 16 - 2 * 12 - 110,
    16,
  );
  const noLocation = breakLines(NO_LOCATION, 390 - 2 * 16, 12);
  expect(failure.length).toBeGreaterThan(1);
  expect(noLocation.length).toBeGreaterThan(1);
  for (const line of [...failure, ...noLocation]) {
    expect(bench.texts()).toContain(line);
  }
});
