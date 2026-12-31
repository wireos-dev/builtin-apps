import { expect, test } from "bun:test";
import { ASKS_USER_KEY, PROTOCOL_VERSION } from "wireos/mcp";
import type { Question } from "../../shared/src/confirm.ts";
import { regionOf } from "../../shared/src/region.ts";
import { Clock } from "../src/clock.ts";
import { clockTools } from "../src/tools.ts";

const META = {
  "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
};

const REGION = regionOf({
  timeZone: "Asia/Taipei",
  locale: "en-US",
  hourCycle: 12,
});

function setUp(answer = true) {
  let id = 0;
  const time = { now: Date.parse("2026-12-31T02:00:00Z") };
  const clock = new Clock({
    now: () => time.now,
    newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`,
  });
  const asked: Question[] = [];
  const server = clockTools(clock, "1.1.0", {
    confirm: async (question) => {
      asked.push(question);
      return answer;
    },
    region: () => REGION,
    now: () => time.now,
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
  return { clock, time, server, call, asked };
}

test("the tools are listed, and those that change the clock ask the user", async () => {
  const { server } = setUp();
  const response = (await server.handle({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: { _meta: META },
  })) as {
    result: { tools: { name: string; _meta?: Record<string, unknown> }[] };
  };
  const tools = response.result.tools;
  expect(tools.map((tool) => tool.name)).toEqual([
    "list_world_clocks",
    "add_world_clock",
    "remove_world_clock",
    "list_alarms",
    "create_alarm",
    "update_alarm",
    "delete_alarm",
    "get_timer",
    "start_timer",
    "cancel_timer",
  ]);
  const asking = tools.filter((tool) => tool._meta?.[ASKS_USER_KEY] === true);
  expect(asking.map((tool) => tool.name)).toEqual([
    "add_world_clock",
    "remove_world_clock",
    "create_alarm",
    "update_alarm",
    "delete_alarm",
    "start_timer",
    "cancel_timer",
  ]);
});

test("a world clock is added by its city and listed with its time", async () => {
  const { call, asked } = setUp();
  const added = await call("add_world_clock", { place: "Tokyo" });
  expect(added.isError).toBe(false);
  expect(asked[0]?.details).toEqual(["Tokyo", "Asia/Tokyo"]);
  const listed = await call("list_world_clocks");
  expect(listed.structuredContent).toEqual({
    clocks: [
      {
        id: "00000000-0000-4000-8000-000000000001",
        timeZone: "Asia/Tokyo",
        label: "Tokyo",
        now: "2026-12-31, 11:00",
      },
    ],
  });
  const unknown = await call("add_world_clock", { place: "Atlantis" });
  expect(unknown.isError).toBe(true);
});

test("an alarm is made, changed, and deleted, with the user's say", async () => {
  const { call, asked, clock } = setUp();
  const made = await call("create_alarm", {
    hour: 7,
    minute: 30,
    label: "Run",
    repeats: true,
  });
  expect(asked[0]?.details).toEqual(["Run", "7:30 AM, every day"]);
  expect(made.structuredContent).toMatchObject({
    hour: 7,
    minute: 30,
    enabled: true,
    // 7:30 in Taipei, the next morning.
    nextRing: "2026-12-31T23:30:00.000Z",
  });
  const id = clock.alarms()[0]?.id;
  await call("update_alarm", { id, hour: 8, enabled: false });
  expect(asked[1]?.details).toEqual([
    "Run",
    "7:30 AM, every day → 8:30 AM, every day",
    "Off",
  ]);
  expect(clock.alarm(String(id))).toMatchObject({ hour: 8, enabled: false });
  await call("delete_alarm", { id });
  expect(clock.alarms()).toEqual([]);
  expect((await call("delete_alarm", { id })).isError).toBe(true);
});

test("a declined change is not made, and the agent is told", async () => {
  const { call, clock } = setUp(false);
  const result = await call("start_timer", { seconds: 600 });
  expect(result.isError).toBe(true);
  expect(result.content[0]?.text).toContain("declined");
  expect(clock.timer().state).toBe("idle");
});

test("the timer is started, read, and cancelled", async () => {
  const { call, asked, time } = setUp();
  const started = await call("start_timer", { seconds: 600, label: "Tea" });
  expect(asked[0]).toMatchObject({
    details: ["Tea", "10:00"],
    destructive: false,
  });
  expect(started.structuredContent).toMatchObject({
    state: "running",
    durationSeconds: 600,
    remainingSeconds: 600,
    label: "Tea",
  });
  time.now += 61_000;
  const read = await call("get_timer");
  expect(read.structuredContent).toMatchObject({ remainingSeconds: 539 });
  // A new timer in place of one that runs is asked as one that loses it.
  await call("start_timer", { seconds: 60 });
  expect(asked[1]).toMatchObject({ destructive: true });
  await call("cancel_timer");
  expect((await call("get_timer")).structuredContent).toMatchObject({
    state: "idle",
  });
  expect((await call("cancel_timer")).isError).toBe(true);
});
