import { expect, test } from "bun:test";
import { PROTOCOL_VERSION } from "wireos/mcp";
import { Reminders } from "../src/reminders.ts";
import { SqliteReminderStore } from "../src/store.ts";
import { remindersTools } from "../src/tools.ts";

const META = {
  "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
};

function setUp() {
  let id = 0;
  const clock = { now: Date.parse("2026-12-29T00:00:00Z") };
  const reminders = new Reminders(new SqliteReminderStore(":memory:"), {
    now: () => clock.now,
    newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`,
  });
  const server = remindersTools(reminders, "0.7.0");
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
  return { reminders, clock, server, call };
}

function titles(result: { structuredContent?: unknown }): string[] {
  return (
    result.structuredContent as { reminders: { title: string }[] }
  ).reminders.map((r) => r.title);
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
    "list_reminders",
    "search_reminders",
    "create_reminder",
    "update_reminder",
    "complete_reminder",
    "delete_reminder",
  ]);
  expect(response.result.tools[0]?.annotations).toMatchObject({
    readOnlyHint: true,
  });
  expect(response.result.tools[5]?.annotations).toMatchObject({
    destructiveHint: true,
  });
});

test("an agent makes, lists, finds, changes, completes, and deletes reminders", async () => {
  const { reminders, clock, call } = setUp();
  const made = await call("create_reminder", {
    title: "Call the bank",
    dueAt: "2026-12-30T09:00:00+08:00",
    timeZone: "Asia/Taipei",
    alarm: true,
  });
  expect(made.isError).toBe(false);
  expect(made.structuredContent).toEqual({
    id: "00000000-0000-4000-8000-000000000001",
    title: "Call the bank",
    notes: "",
    dueAt: "2026-12-30T01:00:00.000Z",
    timeZone: "Asia/Taipei",
    alarm: true,
    completed: null,
    created: "2026-12-29T00:00:00.000Z",
    updated: "2026-12-29T00:00:00.000Z",
  });
  await call("create_reminder", { title: "Milk", notes: "Oat milk" });
  const rent = await call("create_reminder", {
    title: "Rent",
    dueDate: "2026-12-30",
  });
  expect(rent.structuredContent).toMatchObject({ dueDate: "2026-12-30" });

  // The day starts in Taipei before nine there.
  expect(
    titles(await call("list_reminders", { timeZone: "Asia/Taipei" })),
  ).toEqual(["Rent", "Call the bank", "Milk"]);
  expect(titles(await call("search_reminders", { text: "OAT" }))).toEqual([
    "Milk",
  ]);

  const id = "00000000-0000-4000-8000-000000000001";
  const changed = await call("update_reminder", {
    id,
    title: "Call the bank about the card",
    noDue: true,
  });
  expect(changed.structuredContent).toMatchObject({
    title: "Call the bank about the card",
    alarm: true,
  });
  expect(changed.structuredContent).not.toHaveProperty("dueAt");
  expect(reminders.get(id)?.due).toBeNull();

  clock.now = Date.parse("2026-12-29T10:00:00Z");
  const done = await call("complete_reminder", { id });
  expect(done.structuredContent).toMatchObject({
    completed: "2026-12-29T10:00:00.000Z",
  });
  expect(titles(await call("list_reminders", {}))).toEqual(["Rent", "Milk"]);
  expect(
    titles(await call("list_reminders", { includeCompleted: true })),
  ).toEqual(["Rent", "Milk", "Call the bank about the card"]);
  const undone = await call("complete_reminder", { id, completed: false });
  expect(undone.structuredContent).toMatchObject({ completed: null });

  expect((await call("delete_reminder", { id })).structuredContent).toEqual({
    deleted: id,
  });
  expect(reminders.get(id)).toBeUndefined();
});

test("what the reminders refuse is told to the agent", async () => {
  const { call } = setUp();
  const refusal = async (name: string, args: Record<string, unknown>) => {
    const result = await call(name, args);
    expect(result.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
    return result.content[0]?.text ?? "";
  };
  expect(
    await refusal("create_reminder", {
      title: "Both",
      dueDate: "2026-12-30",
      dueAt: "2026-12-30T09:00:00Z",
    }),
  ).toContain("not both");
  expect(
    await refusal("create_reminder", {
      title: "Zone without a time",
      timeZone: "Asia/Taipei",
    }),
  ).toContain("dueAt");
  expect(
    await refusal("create_reminder", {
      title: "Where",
      dueAt: "2026-12-30T09:00:00Z",
      timeZone: "Mars/Olympus",
    }),
  ).toContain("time zone");
  expect(await refusal("create_reminder", { title: "" })).toContain(
    "invalid arguments",
  );
  expect(
    await refusal("create_reminder", { title: "Late", dueDate: "2026-02-30" }),
  ).toContain("invalid arguments");
  expect(
    await refusal("list_reminders", { timeZone: "Mars/Olympus" }),
  ).toContain("time zone");
  const missing = "00000000-0000-4000-8000-000000000009";
  expect(await refusal("delete_reminder", { id: missing })).toContain(
    "no reminder",
  );
  expect(
    await refusal("update_reminder", { id: missing, title: "x" }),
  ).toContain("no reminder");
  expect(await refusal("complete_reminder", { id: missing })).toContain(
    "no reminder",
  );
  await call("create_reminder", { title: "Milk" });
  expect(
    await refusal("update_reminder", {
      id: "00000000-0000-4000-8000-000000000001",
      noDue: true,
      dueDate: "2026-12-30",
    }),
  ).toContain("not both");
  expect(await refusal("delete_reminder", { id: "not a uuid" })).toContain(
    "invalid arguments",
  );
});

test("a long list is cut to fit, and says so", async () => {
  const { reminders, call } = setUp();
  for (let i = 0; i < 40; i++) {
    reminders.create({ title: `Task ${i}`, notes: "n".repeat(5000) });
  }
  const listed = await call("list_reminders", {});
  const { reminders: shown, more } = listed.structuredContent as {
    reminders: { notes: string; notesLength: number }[];
    more: boolean;
  };
  expect(more).toBe(true);
  expect(shown.length).toBeGreaterThan(1);
  expect(shown.length).toBeLessThan(40);
  expect(shown[0]).toMatchObject({ notesLength: 5000 });
  expect(shown[0]?.notes).toHaveLength(2000);
  const found = await call("search_reminders", { text: "task", limit: 200 });
  expect((found.structuredContent as { more: boolean }).more).toBe(true);
});
