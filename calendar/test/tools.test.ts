import { expect, test } from "bun:test";
import { ASKS_USER_KEY, PROTOCOL_VERSION } from "wireos/mcp";
import { type Question, Questions } from "../../shared/src/confirm.ts";
import { formatTime, regionOf } from "../../shared/src/region.ts";
import { Calendar } from "../src/events.ts";
import { SqliteEventStore } from "../src/store.ts";
import { calendarTools, whenOf } from "../src/tools.ts";

const META = {
  "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
};

const REGION = regionOf({
  timeZone: "Asia/Taipei",
  locale: "en-US",
  hourCycle: 12,
});

const time = (hour: number) => formatTime({ hour, minute: 0 }, REGION);

/** The calendar and its tools, which ask `confirm`: by default, one that
 * says yes to all and keeps what it was asked. */
function setUp(confirm?: (question: Question) => Promise<boolean>) {
  let id = 0;
  const calendar = new Calendar(new SqliteEventStore(":memory:"), {
    newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`,
  });
  const asked: Question[] = [];
  const server = calendarTools(calendar, "0.7.0", {
    confirm: async (question) => {
      asked.push(question);
      return confirm === undefined ? true : confirm(question);
    },
    region: () => REGION,
    // In the year of the events the tests make, so their days say none.
    now: () => Date.parse("2027-01-01T00:00:00Z"),
  });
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
  return { calendar, server, call, asked };
}

/** Lets what waits on promises run. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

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
  const { call, asked } = setUp();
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
  // Nothing is asked of the user before the arguments are found valid.
  expect(asked).toEqual([]);
});

test("the tools that change the calendar say that they ask the user", async () => {
  const { server } = setUp();
  const response = (await server.handle({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: { _meta: META },
  })) as { result: { tools: { name: string; _meta?: object }[] } };
  const asking = response.result.tools
    .filter((tool) => tool._meta?.[ASKS_USER_KEY as never] === true)
    .map((tool) => tool.name);
  expect(asking).toEqual(["create_event", "update_event", "delete_event"]);
});

test("nothing is made until the user says yes", async () => {
  const questions = new Questions();
  const { calendar, call } = setUp(questions.ask);
  const made = call("create_event", {
    title: "Lunch with Amy",
    start: "2027-01-01T12:00:00+08:00",
    timeZone: "Asia/Taipei",
  });
  await settled();
  expect(questions.current).toEqual({
    title: "Add this event?",
    details: ["Lunch with Amy", `Fri, Jan 1, ${time(12)} – ${time(13)}`],
    confirm: "Add",
    destructive: false,
  });
  expect(calendar.search("Lunch")).toEqual([]);
  questions.answer(true);
  expect((await made).isError).toBe(false);
  expect(calendar.search("Lunch")).toHaveLength(1);
});

test("what the user declines is not done, and the agent is told", async () => {
  const { calendar, call, asked } = setUp(async () => false);
  const declined = await call("create_event", {
    title: "Trip",
    startDate: "2027-01-01",
    endDate: "2027-01-03",
  });
  expect(declined.isError).toBe(true);
  expect(declined.content[0]?.text).toContain(
    'The user declined: add the event "Trip"',
  );
  expect(calendar.search("Trip")).toEqual([]);
  expect(asked[0]?.details).toEqual(["Trip", "Fri, Jan 1 – Sun, Jan 3"]);

  const { id } = calendar.create({
    title: "Standup",
    time: { kind: "allDay", startDate: "2027-01-04", endDate: "2027-01-04" },
  });
  const changed = await call("update_event", {
    id,
    title: "Retro",
    startDate: "2027-01-05",
  });
  expect(changed.content[0]?.text).toContain("declined");
  expect(asked[1]).toEqual({
    title: "Change this event?",
    details: [
      "Standup → Retro",
      "Mon, Jan 4, all day",
      "→ Tue, Jan 5, all day",
    ],
    confirm: "Save",
    destructive: false,
  });
  const deleted = await call("delete_event", { id });
  expect(deleted.content[0]?.text).toContain("declined");
  expect(asked[2]).toEqual({
    title: "Delete this event?",
    details: ["Standup", "Mon, Jan 4, all day"],
    confirm: "Delete",
    destructive: true,
  });
  expect(calendar.get(id)).toMatchObject({ title: "Standup" });
});

test("reading the calendar asks nothing", async () => {
  const { call, asked } = setUp(async () => false);
  await call("list_events", { from: "2027-01-01", to: "2027-01-07" });
  await call("search_events", { text: "lunch" });
  expect(asked).toEqual([]);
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

test("a question's day of another year says its year", () => {
  const start = Date.parse("2028-01-07T04:00:00Z");
  const time = {
    kind: "timed",
    start,
    end: start + 3_600_000,
    timeZone: "Asia/Taipei",
  } as const;
  const now = Date.parse("2027-12-29T04:00:00Z");
  expect(whenOf(time, REGION, now)).toStartWith("Fri, Jan 7, 2028, ");
  expect(whenOf(time, REGION, start)).toStartWith("Fri, Jan 7, ");
  expect(whenOf(time, REGION, start)).not.toContain("2028");
});

test("a new start keeps the event's time zone and length, in one change", async () => {
  const { calendar, call, asked } = setUp();
  const made = await call("create_event", {
    title: "Lunch with Amy",
    start: "2027-01-01T12:00:00+08:00",
    end: "2027-01-01T13:30:00+08:00",
    timeZone: "Asia/Taipei",
  });
  const { id } = made.structuredContent as { id: string };
  const moved = await call("update_event", {
    id,
    start: "2027-01-01T13:00:00+08:00",
  });
  expect(moved.structuredContent).toMatchObject({
    start: "2027-01-01T05:00:00.000Z",
    end: "2027-01-01T06:30:00.000Z",
    timeZone: "Asia/Taipei",
  });
  expect(asked).toHaveLength(2);
  // An end alone keeps the start.
  await call("update_event", { id, end: "2027-01-01T15:00:00+08:00" });
  expect(calendar.get(id)?.time).toMatchObject({
    start: Date.parse("2027-01-01T05:00:00Z"),
    end: Date.parse("2027-01-01T07:00:00Z"),
    timeZone: "Asia/Taipei",
  });
  // A time zone alone keeps the times.
  await call("update_event", { id, timeZone: "Asia/Tokyo" });
  expect(calendar.get(id)?.time).toMatchObject({
    start: Date.parse("2027-01-01T05:00:00Z"),
    timeZone: "Asia/Tokyo",
  });
});

test("a change to what is there already asks nothing, and says so", async () => {
  const { calendar, call, asked } = setUp();
  const { id } = calendar.create({
    title: "Lunch",
    time: {
      kind: "timed",
      start: Date.parse("2027-01-01T05:00:00Z"),
      end: Date.parse("2027-01-01T06:00:00Z"),
      timeZone: "Asia/Taipei",
    },
  });
  const updated = calendar.get(id)?.updated;
  const same = await call("update_event", {
    id,
    title: "Lunch",
    start: "2027-01-01T13:00:00+08:00",
    end: "2027-01-01T14:00:00+08:00",
    timeZone: "Asia/Taipei",
  });
  expect(same.isError).toBe(false);
  expect(same.structuredContent).toMatchObject({
    unchanged: true,
    event: { id, title: "Lunch", timeZone: "Asia/Taipei" },
  });
  expect(asked).toEqual([]);
  expect(calendar.get(id)?.updated).toBe(updated);
  const missing = await call("update_event", {
    id: "00000000-0000-4000-8000-00000000ffff",
    title: "x",
  });
  expect(missing.isError).toBe(true);
});

test("an event at the same time is said in the question and the result", async () => {
  const { calendar, call, asked } = setUp();
  const dentist = calendar.create({
    title: "Dentist",
    time: {
      kind: "timed",
      start: Date.parse("2027-01-05T06:00:00Z"),
      end: Date.parse("2027-01-05T07:00:00Z"),
      timeZone: "Asia/Taipei",
    },
  });
  const made = await call("create_event", {
    title: "Meeting with Sam",
    start: "2027-01-05T14:30:00+08:00",
    timeZone: "Asia/Taipei",
  });
  expect(asked[0]?.details.at(-1)).toBe("At the same time: Dentist");
  expect((made.structuredContent as { overlaps: unknown }).overlaps).toEqual([
    {
      id: dentist.id,
      title: "Dentist",
      start: "2027-01-05T06:00:00.000Z",
      end: "2027-01-05T07:00:00.000Z",
    },
  ]);
  // Moved clear of it, the meeting overlaps nothing, and is not its own
  // overlap.
  const { id } = made.structuredContent as { id: string };
  const moved = await call("update_event", {
    id,
    start: "2027-01-05T15:00:00+08:00",
  });
  expect(moved.structuredContent).not.toHaveProperty("overlaps");
  expect(asked[1]?.details).not.toContain("At the same time: Dentist");
  // Moved back onto it, it does.
  const back = await call("update_event", {
    id,
    start: "2027-01-05T14:00:00+08:00",
  });
  expect(asked[2]?.details.at(-1)).toBe("At the same time: Dentist");
  expect(
    (back.structuredContent as { overlaps: { title: string }[] }).overlaps,
  ).toMatchObject([{ title: "Dentist" }]);
});

test("the instructions for the agent say to look a day up before booking it", async () => {
  const { server } = setUp();
  const response = (await server.handle({
    jsonrpc: "2.0",
    id: 1,
    method: "server/discover",
    params: { _meta: META },
  })) as { result: { instructions: string } };
  expect(response.result.instructions).toContain("list the events of its day");
});
