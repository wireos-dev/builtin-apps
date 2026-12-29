import { expect, test } from "bun:test";
import { PROTOCOL_VERSION } from "wireos/mcp";
import { MemoryFiles } from "../src/files.ts";
import { Notes } from "../src/notes.ts";
import { READ_LENGTH, WRITE_LENGTH, notesTools } from "../src/tools.ts";

const META = {
  "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
};

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function setUp() {
  let id = 0;
  const clock = { now: Date.parse("2026-12-29T00:00:00Z") };
  const notes = new Notes(new MemoryFiles(() => clock.now), {
    newId: () => uuid(++id),
  });
  const server = notesTools(notes, "0.7.0");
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
  return { notes, clock, server, call };
}

function titles(result: { structuredContent?: unknown }): string[] {
  return (result.structuredContent as { notes: { title: string }[] }).notes.map(
    (n) => n.title,
  );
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
    "list_folders",
    "list_notes",
    "search_notes",
    "read_note",
    "create_note",
    "update_note",
    "append_to_note",
    "move_note",
    "delete_note",
    "create_folder",
  ]);
  expect(response.result.tools[3]?.annotations).toMatchObject({
    readOnlyHint: true,
  });
  expect(response.result.tools[8]?.annotations).toMatchObject({
    destructiveHint: true,
  });
});

test("an agent makes folders and notes, finds, reads, changes, moves, and deletes them", async () => {
  const { notes, clock, call } = setUp();
  const first = uuid(1);
  const work = await call("create_folder", { name: "Work" });
  expect(work.structuredContent).toEqual({
    id: uuid(2),
    name: "Work",
    parentId: null,
    noteCount: 0,
  });

  const made = await call("create_note", {
    markdown: "# Groceries\n- Milk\n- Eggs",
  });
  expect(made.isError).toBe(false);
  expect(made.structuredContent).toEqual({
    id: uuid(3),
    folderId: first,
    title: "Groceries",
    preview: "Milk",
    created: "2026-12-29T00:00:00.000Z",
    updated: "2026-12-29T00:00:00.000Z",
    markdown: "# Groceries\n- Milk\n- Eggs",
    offset: 0,
    length: 25,
  });
  clock.now += 1000;
  await call("create_note", { folderId: uuid(2), markdown: "Plans for 2027" });

  const folders = (
    (await call("list_folders", {})).structuredContent as {
      folders: { name: string; noteCount: number }[];
    }
  ).folders;
  expect(folders.map((f) => [f.name, f.noteCount])).toEqual([
    ["Notes", 1],
    ["Work", 1],
  ]);
  expect(titles(await call("list_notes", {}))).toEqual([
    "Plans for 2027",
    "Groceries",
  ]);
  expect(
    (await call("list_notes", { limit: 1 })).structuredContent,
  ).toMatchObject({ total: 2 });
  expect(titles(await call("list_notes", { folderId: first }))).toEqual([
    "Groceries",
  ]);
  expect(titles(await call("search_notes", { text: "EGGS" }))).toEqual([
    "Groceries",
  ]);

  const id = uuid(3);
  clock.now += 1000;
  const replaced = await call("update_note", {
    id,
    markdown: "# Shopping\n- Milk",
  });
  expect(replaced.structuredContent).toMatchObject({
    title: "Shopping",
    updated: "2026-12-29T00:00:02.000Z",
  });
  const appended = await call("append_to_note", { id, markdown: "- Bread" });
  expect(appended.structuredContent).toMatchObject({
    markdown: "- Bread",
    offset: 18,
    length: 25,
  });
  expect(notes.getNote(id)?.markdown).toBe("# Shopping\n- Milk\n- Bread");
  expect(
    (await call("read_note", { id, offset: 11 })).structuredContent,
  ).toMatchObject({ markdown: "- Milk\n- Bread", offset: 11 });

  const moved = await call("move_note", { id, folderId: uuid(2) });
  expect(moved.structuredContent).toMatchObject({ folderId: uuid(2) });

  expect((await call("delete_note", { id })).structuredContent).toEqual({
    deleted: id,
  });
  expect(notes.getNote(id)).toBeUndefined();
});

test("a long note is written and read in parts", async () => {
  const { notes, call } = setUp();
  const part = "x".repeat(WRITE_LENGTH - 1);
  const made = await call("create_note", { markdown: part });
  const id = (made.structuredContent as { id: string }).id;
  expect(made.structuredContent).toMatchObject({
    offset: 0,
    length: part.length,
    next: READ_LENGTH,
  });
  await call("append_to_note", { id, markdown: part });
  const whole = notes.getNote(id)?.markdown ?? "";
  expect(whole).toBe(`${part}\n${part}`);

  let read = "";
  let offset: number | undefined = 0;
  while (offset !== undefined) {
    const result = (await call("read_note", { id, offset }))
      .structuredContent as { markdown: string; next?: number };
    expect(result.markdown.length).toBeLessThanOrEqual(READ_LENGTH);
    read += result.markdown;
    offset = result.next;
  }
  expect(read).toBe(whole);
});

test("what the notes refuse is told to the agent", async () => {
  const { call } = setUp();
  const refusal = async (name: string, args: Record<string, unknown>) => {
    const result = await call(name, args);
    expect(result.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
    return result.content[0]?.text ?? "";
  };
  const missing = uuid(9);
  expect(await refusal("read_note", { id: missing })).toContain("no note");
  expect(
    await refusal("update_note", { id: missing, markdown: "x" }),
  ).toContain("no note");
  expect(
    await refusal("append_to_note", { id: missing, markdown: "x" }),
  ).toContain("no note");
  expect(await refusal("delete_note", { id: missing })).toContain("no note");
  expect(
    await refusal("create_note", { folderId: missing, markdown: "x" }),
  ).toContain("no folder");
  expect(await refusal("list_notes", { folderId: missing })).toContain(
    "no folder",
  );
  expect(await refusal("create_folder", { name: "a/b" })).toContain(
    "folder's name",
  );
  expect(
    await refusal("create_note", { markdown: "x".repeat(WRITE_LENGTH + 1) }),
  ).toContain("invalid arguments");
  const made = await call("create_note", { markdown: "Short" });
  const id = (made.structuredContent as { id: string }).id;
  expect(await refusal("read_note", { id, offset: 6 })).toContain("offset");
  expect(await refusal("move_note", { id, folderId: missing })).toContain(
    "no folder",
  );
  expect(await refusal("delete_note", { id: "not a uuid" })).toContain(
    "invalid arguments",
  );
});

test("a part of a note fits in a message of the system channel", async () => {
  const { server, call } = setUp();
  // A control character takes the most bytes once escaped.
  const made = await call("create_note", { markdown: "\u0001".repeat(4000) });
  const id = (made.structuredContent as { id: string }).id;
  await call("append_to_note", { id, markdown: "\u0001".repeat(4000) });
  const response = await server.handle({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "read_note", arguments: { id }, _meta: META },
  });
  const bytes = new TextEncoder().encode(JSON.stringify(response)).length;
  expect(bytes).toBeLessThanOrEqual(64 * 1024);
});
