// forecast.json and places.json are answers of Open-Meteo
// (https://open-meteo.com), fetched on 2026-12-31, under CC BY 4.0;
// forecast.json's hourly is_day was added later, from its sunrise and
// sunset.

import { expect, test } from "bun:test";
import {
  DEFAULT_PLACE,
  FORECAST_HOST,
  GEOCODING_HOST,
  REFRESH_MS,
  RETRY_MS,
  Weather,
  WeatherError,
  describe,
  forecastUrl,
  formatTemperature,
  formatWind,
  geocodingUrl,
  glyphOf,
  parseForecast,
  parsePlaces,
  unitOf,
} from "../src/weather.ts";
import forecast from "./forecast.json" with { type: "json" };
import places from "./places.json" with { type: "json" };

test("the URLs ask Open-Meteo's two hosts for what is shown", () => {
  const url = new URL(forecastUrl(DEFAULT_PLACE));
  expect(url.host).toBe(FORECAST_HOST);
  expect(url.searchParams.get("latitude")).toBe("37.7700");
  expect(url.searchParams.get("timezone")).toBe("auto");
  expect(url.searchParams.get("daily")).toContain("temperature_2m_max");
  const search = new URL(geocodingUrl("São Paulo", "pt"));
  expect(search.host).toBe(GEOCODING_HOST);
  expect(search.searchParams.get("name")).toBe("São Paulo");
});

test("a forecast is read from Open-Meteo's answer", () => {
  const parsed = parseForecast(forecast, 1);
  expect(parsed.current).toEqual({
    time: "2026-12-30T19:15",
    temperature: 9.9,
    apparentTemperature: 7.3,
    humidity: 78,
    windSpeed: 12,
    code: 0,
    isDay: false,
  });
  expect(parsed.hours.length).toBe(24);
  // The sun rises at 07:24 and sets at 17:00 on 2026-12-31.
  expect(parsed.hours.map((hour) => hour.isDay).indexOf(true)).toBe(13);
  expect(parsed.hours[13]?.time).toBe("2026-12-31T08:00");
  expect(parsed.hours[22]).toMatchObject({
    time: "2026-12-31T17:00",
    isDay: false,
  });
  expect(parsed.days.length).toBe(7);
  expect(parsed.days[0]).toMatchObject({ date: "2026-12-30", code: 65 });
});

test("an answer without a forecast, or a refusal, is an error that says so", () => {
  expect(() => parseForecast("<html>", 0)).toThrow(WeatherError);
  expect(() =>
    parseForecast({ error: true, reason: "Latitude must be in range" }, 0),
  ).toThrow("Open-Meteo refused: Latitude must be in range");
  const { hourly: _, ...withoutHours } = forecast;
  expect(() => parseForecast(withoutHours, 0)).toThrow(WeatherError);
});

test("places are read from a search, and a search that found none is empty", () => {
  expect(parsePlaces(places)[0]).toEqual({
    name: "Taipei",
    region: "Taiwan",
    latitude: 25.05306,
    longitude: 121.52639,
    timeZone: "Asia/Taipei",
  });
  expect(parsePlaces({ generationtime_ms: 0.1 })).toEqual([]);
});

test("codes, temperatures, and winds are written for the user", () => {
  expect(describe(63)).toBe("Rain");
  expect(describe(1234)).toBe("Unknown");
  expect(glyphOf(0, false)).toBe("🌙");
  expect(unitOf("en-US")).toBe("fahrenheit");
  expect(unitOf("en-GB")).toBe("celsius");
  expect(unitOf("zh-TW")).toBe("celsius");
  expect(formatTemperature(9.9, "celsius")).toBe("10°");
  expect(formatTemperature(9.9, "fahrenheit")).toBe("50°");
  expect(formatTemperature(-0.4, "celsius")).toBe("0°");
  expect(formatWind(12, "celsius")).toBe("12 km/h");
  expect(formatWind(16.09344, "fahrenheit")).toBe("10 mph");
});

test("a place's forecast is fetched, kept, failed visibly, and fetched again when stale", async () => {
  const time = { now: 1_000 };
  const answers: unknown[] = [forecast, new Error("offline"), forecast];
  const asked: string[] = [];
  const weather = new Weather(
    async (url) => {
      asked.push(url);
      const answer = answers.shift();
      if (answer instanceof Error) {
        throw answer;
      }
      return answer;
    },
    { now: () => time.now },
  );
  const [home] = weather.places();
  if (home === undefined) {
    throw new Error("no default place");
  }
  expect(weather.stale(home.id)).toBe(true);
  await weather.refresh(home);
  expect(weather.status(home.id).kind).toBe("ready");
  expect(weather.stale(home.id)).toBe(false);
  time.now += REFRESH_MS;
  expect(weather.stale(home.id)).toBe(true);
  await expect(weather.refresh(home)).rejects.toThrow("offline");
  // The forecast before stays, beside why the fetch failed, which is
  // not tried again by itself at once.
  expect(weather.status(home.id)).toMatchObject({
    kind: "failed",
    error: "offline",
    forecast: { fetchedAt: 1_000 },
  });
  expect(weather.stale(home.id)).toBe(false);
  time.now += RETRY_MS;
  expect(weather.stale(home.id)).toBe(true);
  await weather.refresh(home);
  expect(weather.status(home.id).kind).toBe("ready");
  expect(asked.length).toBe(3);
});

test("places are searched, kept once each, and removed", async () => {
  const weather = new Weather(async () => places);
  const [taipei] = await weather.search("Taipei");
  if (taipei === undefined) {
    throw new Error("no Taipei");
  }
  const kept = weather.add(taipei);
  expect(weather.add(taipei)).toBe(kept);
  expect(weather.places().map((place) => place.name)).toEqual([
    "San Francisco",
    "Taipei",
  ]);
  expect(weather.placeNamed("taipei")).toBe(kept);
  expect(weather.remove(kept.id)).toBe(true);
  await expect(weather.search("  ")).rejects.toThrow(WeatherError);
});
