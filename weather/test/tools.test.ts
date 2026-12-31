import { expect, test } from "bun:test";
import { PROTOCOL_VERSION } from "wireos/mcp";
import type { Question } from "../../shared/src/confirm.ts";
import { weatherTools } from "../src/tools.ts";
import { FORECAST_HOST, Weather } from "../src/weather.ts";
import forecast from "./forecast.json" with { type: "json" };
import places from "./places.json" with { type: "json" };

const META = {
  "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
};

function setUp(answer = true, offline = false) {
  let id = 0;
  const fetched: string[] = [];
  const weather = new Weather(
    async (url) => {
      fetched.push(url);
      if (offline) {
        throw new Error("the user did not allow api.open-meteo.com");
      }
      return new URL(url).host === FORECAST_HOST ? forecast : places;
    },
    {
      now: () => Date.parse("2026-12-31T03:00:00Z"),
      newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`,
    },
  );
  const asked: Question[] = [];
  const server = weatherTools(weather, "1.1.0", {
    confirm: async (question) => {
      asked.push(question);
      return answer;
    },
  });
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const response = (await server.handle({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args, _meta: META },
    })) as {
      result: {
        isError: boolean;
        structuredContent?: Record<string, unknown>;
        content: { text: string }[];
      };
    };
    return response.result;
  };
  return { weather, call, asked, fetched };
}

test("the weather at the place shown, or at any named one, asks nothing", async () => {
  const { call, asked } = setUp();
  const here = await call("get_weather");
  expect(here.isError).toBe(false);
  expect(here.structuredContent).toMatchObject({
    place: { name: "San Francisco" },
    current: { temperature: 9.9, conditions: "Clear" },
    source: "Weather data by Open-Meteo.com, CC BY 4.0",
  });
  const there = await call("get_weather", { place: "Taipei" });
  expect(there.structuredContent).toMatchObject({
    place: { name: "Taipei", timeZone: "Asia/Taipei" },
  });
  expect(asked).toEqual([]);
  // A result fits easily in a message of the system channel.
  expect(JSON.stringify(there.structuredContent).length).toBeLessThan(8192);
});

test("a place is kept with the user's say, and removed", async () => {
  const { call, asked, weather } = setUp();
  const added = await call("add_place", { name: "Taipei" });
  expect(asked[0]?.details).toEqual(["Taipei", "Taiwan"]);
  expect(added.structuredContent).toMatchObject({ name: "Taipei" });
  // One kept already is not asked about again.
  await call("add_place", { name: "Taipei" });
  expect(asked.length).toBe(1);
  const listed = await call("list_places");
  expect(
    (listed.structuredContent as { places: { name: string }[] }).places.map(
      (place) => place.name,
    ),
  ).toEqual(["San Francisco", "Taipei"]);
  const id = weather.placeNamed("Taipei")?.id;
  await call("remove_place", { id });
  expect(asked[1]).toMatchObject({ destructive: true });
  expect(weather.placeNamed("Taipei")).toBeUndefined();
});

test("a declined place is not kept", async () => {
  const { call, weather } = setUp(false);
  const result = await call("add_place", { name: "Taipei" });
  expect(result.isError).toBe(true);
  expect(weather.places().length).toBe(1);
});

test("a fetch that fails is told to the agent as it failed", async () => {
  const { call } = setUp(true, true);
  const result = await call("get_weather");
  expect(result.isError).toBe(true);
  expect(result.content[0]?.text).toContain("did not allow");
});
