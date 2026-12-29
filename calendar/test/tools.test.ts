import { expect, test } from "bun:test";
import { PROTOCOL_VERSION } from "wireos/mcp";
import { Calendar } from "../src/events.ts";
import { SqliteEventStore } from "../src/store.ts";
import { calendarTools } from "../src/tools.ts";

const META = {
  "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
};

function setUp() {
  let id = 0;
  const calendar = new Calendar(new SqliteEventStore(":memory:"), {
    newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`,
  });
  const server = calendarTools(calendar, "0.7.0");
  /** Calls the tool `name`, and returns its result. */
  const call = async (name: string, args: Record<string, unknown>) => {
    const response = (await server.handle({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args, _meta: META },
    })) as {
      result: {
        isError: boolean;
        structuredContent?: unknown;
        content: { text: string }[];
      };
    };
    return response.result;
  };
  return { calendar, server, call };
}

test("the tools are listed with their schemas", async () => {
  const { server } = setUp();
  const response = (await server.handle({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: { _meta: META },
  })) as { result: { tools: { name: string; annotations: object }[] } };
  expect(response.result.tools.map((tool) => tool.name)).toEqual([
    "list_events",
    "search_events",
    "create_event",
    "update_event",
    "delete_event",
  ]);
  expect(response.result.tools[4]?.annotations).toMatchObject({
    destructiveHint: true,
  });
});

test("an agent makes, lists, finds, changes, and deletes events", async () => {
  const { calendar, call } = setUp();
  const made = await call("create_event", {
    title: "Lunch",
    start: "2026-12-30T12:00:00+08:00",
    timeZone: "Asia/Taipei",
  });
  expect(made.isError).toBe(false);
  expect(made.structuredContent).toEqual({
    id: "00000000-0000-4000-8000-000000000001",
    title: "Lunch",
    notes: "",
    start: "2026-12-30T04:00:00.000Z",
    end: "2026-12-30T05:00:00.000Z",
    timeZone: "Asia/Taipei",
  });
  await call("create_event", {
    title: "Trip",
    startDate: "2026-12-30",
    endDate: "2027-01-02",
  });
  expect(calendar.search("Trip")).toHaveLength(1);

  const listed = await call("list_events", {
    from: "2026-12-30",
    to: "2026-12-30",
    timeZone: "Asia/Taipei",
  });
  const titles = (
    listed.structuredContent as { events: { title: string }[] }
  ).events.map((e) => e.title);
  expect(titles).toEqual(["Trip", "Lunch"]);
  const found = await call("search_events", { text: "lunch" });
  expect(
    (found.structuredContent as { events: unknown[] }).events,
  ).toHaveLength(1);

  const id = "00000000-0000-4000-8000-000000000001";
  const changed = await call("update_event", {
    id,
    title: "Long lunch",
    end: "2026-12-30T14:00:00+08:00",
    start: "2026-12-30T12:00:00+08:00",
  });
  expect(changed.structuredContent).toMatchObject({
    title: "Long lunch",
    end: "2026-12-30T06:00:00.000Z",
  });
  expect(calendar.get(id)?.title).toBe("Long lunch");

  expect((await call("delete_event", { id })).structuredContent).toEqual({
    deleted: id,
  });
  expect(calendar.get(id)).toBeUndefined();
});

test("what the calendar refuses is told to the agent", async () => {
  const { call } = setUp();
  const refusal = async (name: string, args: Record<string, unknown>) => {
    const result = await call(name, args);
    expect(result.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
    return result.content[0]?.text ?? "";
  };
  expect(await refusal("create_event", { title: "No time" })).toContain(
    "start",
  );
  expect(
    await refusal("create_event", {
      title: "Both",
      start: "2026-12-30T12:00:00Z",
      startDate: "2026-12-30",
    }),
  ).toContain("not both");
  expect(
    await refusal("create_event", {
      title: "Ends first",
      start: "2026-12-30T12:00:00Z",
      end: "2026-12-30T11:00:00Z",
    }),
  ).not.toBe("");
  expect(
    await refusal("create_event", {
      title: "Where",
      start: "2026-12-30T12:00:00Z",
      timeZone: "Mars/Olympus",
    }),
  ).toContain("time zone");
  expect(
    await refusal("create_event", { title: "", start: "2026-12-30T12:00:00Z" }),
  ).toContain("invalid arguments");
  expect(
    await refusal("create_event", { title: "Late", startDate: "2026-02-30" }),
  ).toContain("invalid arguments");
  expect(
    await refusal("list_events", { from: "2026-12-30", to: "2026-12-01" }),
  ).toContain("no days");
  expect(
    await refusal("delete_event", {
      id: "00000000-0000-4000-8000-000000000009",
    }),
  ).toContain("no event");
  expect(
    await refusal("update_event", {
      id: "00000000-0000-4000-8000-000000000009",
      title: "x",
    }),
  ).toContain("no event");
  expect(await refusal("delete_event", { id: "not a uuid" })).toContain(
    "invalid arguments",
  );
});

test("a long list is cut to fit, and says so", async () => {
  const { calendar, call } = setUp();
  for (let i = 0; i < 40; i++) {
    calendar.create({
      title: `Meeting ${i}`,
      notes: "n".repeat(5000),
      time: { kind: "allDay", startDate: "2026-12-30", endDate: "2026-12-30" },
    });
  }
  const listed = await call("list_events", {
    from: "2026-12-30",
    to: "2026-12-30",
  });
  const { events, more } = listed.structuredContent as {
    events: { notes: string; notesLength: number }[];
    more: boolean;
  };
  expect(more).toBe(true);
  expect(events.length).toBeGreaterThan(1);
  expect(events.length).toBeLessThan(40);
  expect(events[0]).toMatchObject({ notesLength: 5000 });
  expect(events[0]?.notes).toHaveLength(2000);
  const found = await call("search_events", { text: "meeting", limit: 200 });
  expect((found.structuredContent as { more: boolean }).more).toBe(true);
});
