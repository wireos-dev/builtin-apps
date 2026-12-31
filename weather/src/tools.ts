// Weather's operations as MCP tools, for an AI agent that reaches the
// weather through the system (WireOS's design decision 30). Reading the
// weather asks nothing; keeping or removing a place asks the user first.

import { McpServer, ToolError } from "wireos/mcp";
import type { Confirm, Question } from "../../shared/src/confirm.ts";
import {
  type Forecast,
  MAX_QUERY_LENGTH,
  type NewPlace,
  type Place,
  type Weather,
  WeatherError,
  describe,
} from "./weather.ts";

/** Runs `operation`, reporting the weather's failures to the agent. */
async function reported<T>(operation: () => Promise<T> | T): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof WeatherError) {
      throw new ToolError(error.message);
    }
    throw error;
  }
}

/** A forecast as the agent sees it: metric, with what each code means. */
function shownForecast(place: Place | NewPlace, forecast: Forecast) {
  const { current } = forecast;
  return {
    place: {
      ...("id" in place ? { id: place.id } : {}),
      name: place.name,
      region: place.region,
      timeZone: place.timeZone,
    },
    units: { temperature: "°C", windSpeed: "km/h", probability: "%" },
    current: {
      localTime: current.time,
      temperature: current.temperature,
      feelsLike: current.apparentTemperature,
      humidity: current.humidity,
      windSpeed: current.windSpeed,
      conditions: describe(current.code),
    },
    hours: forecast.hours.map((hour) => ({
      localTime: hour.time,
      temperature: hour.temperature,
      conditions: describe(hour.code),
      precipitationProbability: hour.precipitationProbability,
    })),
    days: forecast.days.map((day) => ({
      date: day.date,
      min: day.min,
      max: day.max,
      conditions: describe(day.code),
      precipitationProbability: day.precipitationProbability,
      sunrise: day.sunrise,
      sunset: day.sunset,
    })),
    fetchedAt: new Date(forecast.fetchedAt).toISOString(),
    source: "Weather data by Open-Meteo.com, CC BY 4.0",
  };
}

const NAME = {
  type: "string",
  minLength: 1,
  maxLength: MAX_QUERY_LENGTH,
  description:
    "A place's name, such as Paris, or Paris, France to tell it from others.",
} as const;

export interface WeatherToolsOptions {
  readonly confirm?: Confirm;
  /** The language places are named in, such as "en". */
  readonly language?: () => string;
  /** The place the screen shows, for a question that names none. */
  readonly shown?: () => Place | undefined;
}

/** An MCP server with Weather's tools. */
export function weatherTools(
  weather: Weather,
  version: string,
  options: WeatherToolsOptions = {},
): McpServer {
  const language = options.language ?? (() => "en");
  const confirmed = async (question: Question, what: string) => {
    if (options.confirm !== undefined && !(await options.confirm(question))) {
      throw new ToolError(`The user declined: ${what}`);
    }
  };
  /** The first place called `name`, kept or found. */
  const find = async (name: string): Promise<Place | NewPlace> => {
    const kept = weather.placeNamed(name);
    if (kept !== undefined) {
      return kept;
    }
    const [found] = await reported(() => weather.search(name, language()));
    if (found === undefined) {
      throw new ToolError(`no place is called ${JSON.stringify(name)}`);
    }
    return found;
  };
  return new McpServer({
    name: "weather",
    version,
    instructions:
      "The weather now, by the hour for a day, and by the day for a week, at the user's places or any other, from Open-Meteo. Values are metric; the screen shows the user's units.",
  })
    .tool(
      {
        name: "list_places",
        title: "List places",
        description:
          "The places the user keeps in Weather, the one the screen shows first.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
      },
      () => {
        const shown = options.shown?.();
        return {
          places: weather.places().map((place) => ({
            ...place,
            shown: place.id === shown?.id,
          })),
        };
      },
    )
    .tool(
      {
        name: "get_weather",
        title: "Get the weather",
        description:
          "The forecast at a place, kept or not; at the place the screen shows if none is named.",
        inputSchema: { type: "object", properties: { place: NAME } },
        annotations: { readOnlyHint: true, openWorldHint: true },
      },
      async (args) => {
        const { place: name } = args as { place?: string };
        const place =
          name === undefined
            ? (options.shown?.() ?? weather.places()[0])
            : await find(name);
        if (place === undefined) {
          throw new ToolError("the user keeps no place: name one");
        }
        const forecast = await reported(() => weather.refresh(place));
        return shownForecast(place, forecast);
      },
    )
    .tool(
      {
        name: "add_place",
        title: "Add a place",
        description:
          "Keeps the first place called a name on the user's list in Weather.",
        inputSchema: {
          type: "object",
          properties: { name: NAME },
          required: ["name"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
        asksUser: true,
      },
      async (args) => {
        const { name } = args as { name: string };
        const place = await find(name);
        if ("id" in place) {
          return place;
        }
        await confirmed(
          {
            title: "Add this place?",
            details: [place.name, place.region],
            confirm: "Add",
            destructive: false,
          },
          `add the place ${place.name}`,
        );
        return reported(() => weather.add(place));
      },
    )
    .tool(
      {
        name: "remove_place",
        title: "Remove a place",
        description: "Removes a place from the user's list in Weather.",
        inputSchema: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid", description: "Its ID." },
          },
          required: ["id"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
        },
        asksUser: true,
      },
      async (args) => {
        const { id } = args as { id: string };
        const place = weather.place(id);
        if (place === undefined) {
          throw new ToolError(`there is no place ${id}`);
        }
        await confirmed(
          {
            title: "Remove this place?",
            details: [place.name, place.region],
            confirm: "Remove",
            destructive: true,
          },
          `remove the place ${place.name}`,
        );
        weather.remove(id);
        return { removed: id };
      },
    );
}
