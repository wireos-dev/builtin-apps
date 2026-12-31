// Weather's places and forecasts, apart from how they are shown: no
// viewwire and no wireos here. The forecasts come from Open-Meteo
// (https://open-meteo.com), which is free for non-commercial use without
// a key, under CC BY 4.0 (https://open-meteo.com/en/licence), and is
// fetched through whatever `fetchJson` the app is given: the system's
// fetcher, over the system channel, in WireOS.

/** A place the user keeps, where Open-Meteo's geocoding found it. */
export interface Place {
  /** A UUID, which never changes. */
  readonly id: string;
  readonly name: string;
  /** Where it is, such as "California, United States". */
  readonly region: string;
  readonly latitude: number;
  readonly longitude: number;
  /** Its IANA time zone, in which its hours and days are given. */
  readonly timeZone: string;
}

export type NewPlace = Omit<Place, "id">;

/** The weather now, in metric units, as Open-Meteo gives it. */
export interface Current {
  /** Its local time, as Open-Meteo writes it: 2026-12-31T10:00. */
  readonly time: string;
  readonly temperature: number;
  readonly apparentTemperature: number;
  /** Percent. */
  readonly humidity: number;
  /** Kilometers an hour. */
  readonly windSpeed: number;
  /** A WMO weather interpretation code. */
  readonly code: number;
  readonly isDay: boolean;
}

export interface Hour {
  readonly time: string;
  readonly temperature: number;
  readonly code: number;
  /** Percent, or null where the model gives none. */
  readonly precipitationProbability: number | null;
  /** Whether the sun is up in that hour, which picks its glyph. */
  readonly isDay: boolean;
}

export interface Day {
  /** Its date: 2026-12-31. */
  readonly date: string;
  readonly code: number;
  readonly min: number;
  readonly max: number;
  readonly precipitationProbability: number | null;
  readonly sunrise: string;
  readonly sunset: string;
}

export interface Forecast {
  readonly current: Current;
  readonly hours: readonly Hour[];
  readonly days: readonly Day[];
  /** When it was fetched, in milliseconds since the Unix epoch. */
  readonly fetchedAt: number;
}

/** What is known of a place's weather: nothing yet, a fetch under way,
 * a forecast, or why the last fetch failed, with the forecast before it
 * if there was one. */
export type Status =
  | { readonly kind: "none" }
  | { readonly kind: "loading"; readonly forecast?: Forecast }
  | { readonly kind: "ready"; readonly forecast: Forecast }
  | {
      readonly kind: "failed";
      readonly error: string;
      /** When it failed. */
      readonly at: number;
      readonly forecast?: Forecast;
    };

export class WeatherError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WeatherError";
  }
}

/** The hosts Weather fetches from, which its entry in WireOS's registry
 * declares, as a test sees. */
export const FORECAST_HOST = "api.open-meteo.com";
export const GEOCODING_HOST = "geocoding-api.open-meteo.com";

/** How many days and hours a forecast holds: a week, as Open-Meteo gives
 * by default, and a day of hours. */
export const FORECAST_DAYS = 7;
export const FORECAST_HOURS = 24;
/** How many places a search finds, and how many a user keeps: picked, to
 * fit a row of buttons and a list that a person reads. */
export const MAX_FOUND = 5;
export const MAX_PLACES = 16;
/** How long a forecast is kept before it is fetched again: Open-Meteo's
 * models update about hourly, and 15 minutes keeps a session far below
 * its free limit of 600 calls a minute and 10,000 a day
 * (https://open-meteo.com/en/terms). */
export const REFRESH_MS = 15 * 60 * 1000;
/** How long after a fetch failed it is tried again by itself: picked, so
 * that a network that comes back is seen soon, and one that stays down
 * costs a fetch a minute. */
export const RETRY_MS = 60 * 1000;
/** The longest name searched for, which the geocoding API takes. */
export const MAX_QUERY_LENGTH = 100;

/** The place shown until the user adds one: San Francisco, where the
 * agent is told the user is (`USER_LOCATION` in WireOS's
 * agent/src/generate/prompt.ts), since WireOS has no location yet. */
export const DEFAULT_PLACE: NewPlace = {
  name: "San Francisco",
  region: "California, United States",
  latitude: 37.77,
  longitude: -122.42,
  timeZone: "America/Los_Angeles",
};

/** The variables a forecast asks Open-Meteo for. */
const CURRENT = [
  "temperature_2m",
  "apparent_temperature",
  "relative_humidity_2m",
  "wind_speed_10m",
  "weather_code",
  "is_day",
];
const HOURLY = [
  "temperature_2m",
  "weather_code",
  "precipitation_probability",
  "is_day",
];
const DAILY = [
  "weather_code",
  "temperature_2m_max",
  "temperature_2m_min",
  "precipitation_probability_max",
  "sunrise",
  "sunset",
];

/** The URL of the forecast at `place`, in metric units, in its own time
 * zone. */
export function forecastUrl(place: {
  latitude: number;
  longitude: number;
}): string {
  const query = new URLSearchParams({
    latitude: place.latitude.toFixed(4),
    longitude: place.longitude.toFixed(4),
    current: CURRENT.join(","),
    hourly: HOURLY.join(","),
    daily: DAILY.join(","),
    timezone: "auto",
    forecast_days: String(FORECAST_DAYS),
    forecast_hours: String(FORECAST_HOURS),
  });
  return `https://${FORECAST_HOST}/v1/forecast?${query}`;
}

/** The URL that finds places called `name`, named in `language`. */
export function geocodingUrl(name: string, language: string): string {
  const query = new URLSearchParams({
    name,
    count: String(MAX_FOUND),
    language,
    format: "json",
  });
  return `https://${GEOCODING_HOST}/v1/search?${query}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numberOf(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new WeatherError(`Open-Meteo gave no ${what}`);
  }
  return value;
}

function textOf(value: unknown, what: string): string {
  if (typeof value !== "string") {
    throw new WeatherError(`Open-Meteo gave no ${what}`);
  }
  return value;
}

function arrayOf(
  parent: Record<string, unknown>,
  key: string,
  length: number,
): unknown[] {
  const value = parent[key];
  if (!Array.isArray(value) || value.length < length) {
    throw new WeatherError(`Open-Meteo gave no ${key}`);
  }
  return value;
}

/** A probability, which a model may leave out as null. */
function probabilityOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The forecast in Open-Meteo's answer `json`, fetched at `now`. */
export function parseForecast(json: unknown, now: number): Forecast {
  if (!isObject(json)) {
    throw new WeatherError("Open-Meteo answered with no forecast");
  }
  if (json["error"] === true) {
    throw new WeatherError(
      `Open-Meteo refused: ${String(json["reason"] ?? "no reason given")}`,
    );
  }
  const current = json["current"];
  const hourly = json["hourly"];
  const daily = json["daily"];
  if (!isObject(current) || !isObject(hourly) || !isObject(daily)) {
    throw new WeatherError("Open-Meteo answered with no forecast");
  }
  const hourTimes = arrayOf(hourly, "time", 1);
  const hourTemperatures = arrayOf(hourly, "temperature_2m", hourTimes.length);
  const hourCodes = arrayOf(hourly, "weather_code", hourTimes.length);
  const hourRain = arrayOf(
    hourly,
    "precipitation_probability",
    hourTimes.length,
  );
  const hourIsDay = arrayOf(hourly, "is_day", hourTimes.length);
  const dates = arrayOf(daily, "time", 1);
  const n = dates.length;
  const dayCodes = arrayOf(daily, "weather_code", n);
  const maxima = arrayOf(daily, "temperature_2m_max", n);
  const minima = arrayOf(daily, "temperature_2m_min", n);
  const dayRain = arrayOf(daily, "precipitation_probability_max", n);
  const sunrises = arrayOf(daily, "sunrise", n);
  const sunsets = arrayOf(daily, "sunset", n);
  return {
    current: {
      time: textOf(current["time"], "time"),
      temperature: numberOf(current["temperature_2m"], "temperature"),
      apparentTemperature: numberOf(
        current["apparent_temperature"],
        "apparent temperature",
      ),
      humidity: numberOf(current["relative_humidity_2m"], "humidity"),
      windSpeed: numberOf(current["wind_speed_10m"], "wind speed"),
      code: numberOf(current["weather_code"], "weather code"),
      isDay: current["is_day"] === 1,
    },
    hours: hourTimes.map((time, index) => ({
      time: textOf(time, "hour"),
      temperature: numberOf(hourTemperatures[index], "temperature"),
      code: numberOf(hourCodes[index], "weather code"),
      precipitationProbability: probabilityOf(hourRain[index]),
      isDay: hourIsDay[index] === 1,
    })),
    days: dates.map((date, index) => ({
      date: textOf(date, "date"),
      code: numberOf(dayCodes[index], "weather code"),
      max: numberOf(maxima[index], "highest temperature"),
      min: numberOf(minima[index], "lowest temperature"),
      precipitationProbability: probabilityOf(dayRain[index]),
      sunrise: textOf(sunrises[index], "sunrise"),
      sunset: textOf(sunsets[index], "sunset"),
    })),
    fetchedAt: now,
  };
}

/** The places in Open-Meteo's answer `json` to a search; none if it
 * found none. */
export function parsePlaces(json: unknown): NewPlace[] {
  if (!isObject(json)) {
    throw new WeatherError("Open-Meteo answered with no places");
  }
  if (json["error"] === true) {
    throw new WeatherError(
      `Open-Meteo refused: ${String(json["reason"] ?? "no reason given")}`,
    );
  }
  const results = json["results"];
  if (results === undefined) {
    return [];
  }
  if (!Array.isArray(results)) {
    throw new WeatherError("Open-Meteo answered with no places");
  }
  return results.filter(isObject).flatMap((result) => {
    const { name, latitude, longitude, timezone } = result;
    if (
      typeof name !== "string" ||
      typeof latitude !== "number" ||
      typeof longitude !== "number" ||
      typeof timezone !== "string"
    ) {
      return [];
    }
    const region = [result["admin1"], result["country"]]
      .filter((part): part is string => typeof part === "string")
      .filter((part, index, parts) => parts.indexOf(part) === index)
      .join(", ");
    return [{ name, region, latitude, longitude, timeZone: timezone }];
  });
}

/** What a WMO weather interpretation code means, and a glyph for it by
 * day and by night, from the table in Open-Meteo's documentation
 * (https://open-meteo.com/en/docs), WMO code table 4677. */
const CODES: ReadonlyMap<number, readonly [string, string, string]> = new Map([
  [0, ["Clear", "☀️", "🌙"]],
  [1, ["Mostly Clear", "🌤️", "🌙"]],
  [2, ["Partly Cloudy", "⛅", "☁️"]],
  [3, ["Overcast", "☁️", "☁️"]],
  [45, ["Fog", "🌫️", "🌫️"]],
  [48, ["Freezing Fog", "🌫️", "🌫️"]],
  [51, ["Light Drizzle", "🌦️", "🌧️"]],
  [53, ["Drizzle", "🌦️", "🌧️"]],
  [55, ["Heavy Drizzle", "🌧️", "🌧️"]],
  [56, ["Freezing Drizzle", "🌧️", "🌧️"]],
  [57, ["Heavy Freezing Drizzle", "🌧️", "🌧️"]],
  [61, ["Light Rain", "🌦️", "🌧️"]],
  [63, ["Rain", "🌧️", "🌧️"]],
  [65, ["Heavy Rain", "🌧️", "🌧️"]],
  [66, ["Freezing Rain", "🌧️", "🌧️"]],
  [67, ["Heavy Freezing Rain", "🌧️", "🌧️"]],
  [71, ["Light Snow", "🌨️", "🌨️"]],
  [73, ["Snow", "🌨️", "🌨️"]],
  [75, ["Heavy Snow", "❄️", "❄️"]],
  [77, ["Snow Grains", "🌨️", "🌨️"]],
  [80, ["Light Showers", "🌦️", "🌧️"]],
  [81, ["Showers", "🌧️", "🌧️"]],
  [82, ["Violent Showers", "🌧️", "🌧️"]],
  [85, ["Snow Showers", "🌨️", "🌨️"]],
  [86, ["Heavy Snow Showers", "❄️", "❄️"]],
  [95, ["Thunderstorm", "⛈️", "⛈️"]],
  [96, ["Thunderstorm with Hail", "⛈️", "⛈️"]],
  [99, ["Thunderstorm with Heavy Hail", "⛈️", "⛈️"]],
]);

/** What `code` means, such as "Light Rain". */
export function describe(code: number): string {
  return CODES.get(code)?.[0] ?? "Unknown";
}

/** A glyph for `code`, by day or by night. */
export function glyphOf(code: number, isDay = true): string {
  const entry = CODES.get(code);
  return entry === undefined ? "🌡️" : isDay ? entry[1] : entry[2];
}

export type TemperatureUnit = "celsius" | "fahrenheit";

/** The countries that write temperatures in Fahrenheit: the United
 * States, the Bahamas, Belize, the Cayman Islands, Palau, and Liberia
 * (https://en.wikipedia.org/wiki/Fahrenheit#Usage). */
const FAHRENHEIT_REGIONS = new Set(["US", "BS", "BZ", "KY", "PW", "LR"]);

/** The unit where `locale` is spoken, for the setting "auto". */
export function unitOf(locale: string): TemperatureUnit {
  try {
    const region = new Intl.Locale(locale).maximize().region;
    return region !== undefined && FAHRENHEIT_REGIONS.has(region)
      ? "fahrenheit"
      : "celsius";
  } catch {
    return "celsius";
  }
}

/** `celsius` in `unit`, rounded, with its degree sign. */
export function formatTemperature(
  celsius: number,
  unit: TemperatureUnit,
): string {
  const value = unit === "fahrenheit" ? (celsius * 9) / 5 + 32 : celsius;
  // Math.round makes -0.4 into -0, which is written "0".
  return `${Math.round(value) + 0}°`;
}

/** A wind of `kmh` in the unit that goes with `unit`: miles an hour with
 * Fahrenheit, else kilometers an hour. */
export function formatWind(kmh: number, unit: TemperatureUnit): string {
  return unit === "fahrenheit"
    ? `${Math.round(kmh / 1.609344)} mph`
    : `${Math.round(kmh)} km/h`;
}

/** Fetches JSON from a URL, or throws why it could not. */
export type FetchJson = (url: string) => Promise<unknown>;

export interface WeatherOptions {
  readonly now?: () => number;
  readonly newId?: () => string;
}

/** The user's places and what is known of each one's weather. */
export class Weather {
  private readonly now: () => number;
  private readonly newId: () => string;
  private placeList: Place[];
  private readonly statuses = new Map<string, Status>();
  private readonly listeners: (() => void)[] = [];

  constructor(
    private readonly fetchJson: FetchJson,
    options: WeatherOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.placeList = [{ id: this.newId(), ...DEFAULT_PLACE }];
  }

  onChange(listener: () => void): void {
    this.listeners.push(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  places(): readonly Place[] {
    return this.placeList;
  }

  place(id: string): Place | undefined {
    return this.placeList.find((place) => place.id === id);
  }

  /** The place called `name`, ignoring case, if it is kept. */
  placeNamed(name: string): Place | undefined {
    const wanted = name.trim().toLowerCase();
    return this.placeList.find(
      (place) =>
        place.name.toLowerCase() === wanted ||
        `${place.name}, ${place.region}`.toLowerCase() === wanted,
    );
  }

  status(id: string): Status {
    return this.statuses.get(id) ?? { kind: "none" };
  }

  /** Finds places called `name`, in `language`. */
  async search(name: string, language = "en"): Promise<NewPlace[]> {
    const query = name.trim();
    if (query === "" || query.length > MAX_QUERY_LENGTH) {
      throw new WeatherError(
        `a place's name is 1 to ${MAX_QUERY_LENGTH} characters`,
      );
    }
    return parsePlaces(await this.fetchJson(geocodingUrl(query, language)));
  }

  /** Keeps `place`, after those kept; one kept already is returned. */
  add(place: NewPlace): Place {
    const same = this.placeList.find(
      (kept) =>
        kept.latitude === place.latitude && kept.longitude === place.longitude,
    );
    if (same !== undefined) {
      return same;
    }
    if (this.placeList.length >= MAX_PLACES) {
      throw new WeatherError(`at most ${MAX_PLACES} places`);
    }
    const kept = { id: this.newId(), ...place };
    this.placeList = [...this.placeList, kept];
    this.changed();
    return kept;
  }

  remove(id: string): boolean {
    const before = this.placeList.length;
    this.placeList = this.placeList.filter((place) => place.id !== id);
    this.statuses.delete(id);
    if (this.placeList.length === before) {
      return false;
    }
    this.changed();
    return true;
  }

  /** Whether the forecast of `id` is to be fetched: it is missing or
   * older than `REFRESH_MS`, no fetch of it is under way, and the last
   * did not fail within `RETRY_MS`. */
  stale(id: string): boolean {
    const status = this.status(id);
    switch (status.kind) {
      case "none":
        return true;
      case "loading":
        return false;
      case "ready":
        return this.now() - status.forecast.fetchedAt >= REFRESH_MS;
      case "failed":
        return this.now() - status.at >= RETRY_MS;
    }
  }

  /** Fetches the forecast at `place`, which need not be kept, and keeps
   * it, or why it failed, if the place is kept. */
  async refresh(place: Place | NewPlace): Promise<Forecast> {
    const id = "id" in place ? place.id : undefined;
    const before = id === undefined ? undefined : forecastOf(this.status(id));
    if (id !== undefined) {
      this.statuses.set(id, { kind: "loading", forecast: before });
      this.changed();
    }
    try {
      const forecast = parseForecast(
        await this.fetchJson(forecastUrl(place)),
        this.now(),
      );
      if (id !== undefined && this.place(id) !== undefined) {
        this.statuses.set(id, { kind: "ready", forecast });
        this.changed();
      }
      return forecast;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (id !== undefined && this.place(id) !== undefined) {
        this.statuses.set(id, {
          kind: "failed",
          error: message,
          at: this.now(),
          forecast: before,
        });
        this.changed();
      }
      throw error instanceof WeatherError ? error : new WeatherError(message);
    }
  }
}

/** The forecast `status` holds, if any. */
export function forecastOf(status: Status): Forecast | undefined {
  return status.kind === "none" ? undefined : status.forecast;
}
