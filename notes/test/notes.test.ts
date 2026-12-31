import { expect, test } from "bun:test";
import { MemoryFiles } from "../src/files.ts";
import {
  type NotesChange,
  Notes,
  NotesError,
  headline,
  plainLine,
} from "../src/notes.ts";

function make() {
  let id = 0;
  const clock = { now: 1_000 };
  const files = new MemoryFiles(() => clock.now);
  const notes = new Notes(files, { newId: () => `id-${++id}` });
  const changes: NotesChange[] = [];
  notes.onChange((change) => changes.push(change));
  return { notes, files, clock, changes };
}

test("there is a first folder, and folders nest", () => {
  const { notes, files } = make();
  const [first] = notes.folders();
  expect(first).toEqual({
    id: "id-1",
    name: "Notes",
    parentId: null,
    noteCount: 0,
  });
  const work = notes.createFolder("Work");
  const plans = notes.createFolder("Plans", work.id);
  notes.createFolder("Work");
  expect(notes.folders().map((f) => [f.name, f.parentId])).toEqual([
    ["Notes", null],
    ["Work", null],
    ["Plans", work.id],
    ["Work 2", null],
  ]);
  // Folders are directories, each holding its ID.
  expect(files.read("Work/Plans/.id")).toBe(plans.id);
  expect(notes.renameFolder(plans.id, "Ideas").name).toBe("Ideas");
  expect(files.read("Work/Ideas/.id")).toBe(plans.id);
  expect(notes.moveFolder(plans.id, null).parentId).toBeNull();
  expect(() => notes.moveFolder(work.id, work.id)).toThrow("into itself");
  expect(() => notes.createFolder("a/b")).toThrow(NotesError);
  expect(() => notes.createFolder(".hidden")).toThrow(NotesError);
});

test("notes are Markdown files, kept as they are written", () => {
  const { notes, files, clock } = make();
  const [folder] = notes.folders();
  const id = folder?.id ?? "";
  const markdown =
    "# Packing\n- shirt\n* bulleted\n- dashed again\n<u>under</u> **b** *i* ~~s~~\n- [ ] passport\n- [x] tickets\n  1. nested";
  const note = notes.createNote(id, markdown);
  expect(files.read(`Notes/${note.id}.md`)).toBe(markdown);
  expect(notes.getNote(note.id)).toMatchObject({
    markdown,
    title: "Packing",
    preview: "shirt",
    folderId: id,
    created: 1_000,
  });
  clock.now = 2_000;
  const later = notes.createNote(id, "Second");
  expect(notes.listNotes(id).map((n) => n.id)).toEqual([later.id, note.id]);
  clock.now = 3_000;
  notes.updateNote(note.id, `${markdown}\nmore`);
  expect(notes.listNotes().map((n) => n.id)).toEqual([note.id, later.id]);
  expect(notes.folders()[0]?.noteCount).toBe(2);
});

test("notes move between folders, and go with a deleted folder", () => {
  const { notes, changes } = make();
  const work = notes.createFolder("Work");
  const [first] = notes.folders();
  const note = notes.createNote(first?.id ?? "", "Hello");
  expect(notes.moveNote(note.id, work.id).folderId).toBe(work.id);
  expect(notes.listNotes(first?.id ?? "")).toEqual([]);
  expect(notes.deleteFolder(work.id)).toBe(true);
  expect(notes.getNote(note.id)).toBeUndefined();
  expect(() => notes.deleteFolder(first?.id ?? "")).toThrow("last folder");
  expect(notes.deleteNote(note.id)).toBe(false);
  expect(changes.map((c) => `${c.kind} ${c.what}`)).toEqual([
    "created folder",
    "created note",
    "updated note",
    "deleted folder",
  ]);
});

test("search looks in every note, ignoring case", () => {
  const { notes } = make();
  const [first] = notes.folders();
  notes.createNote(first?.id ?? "", "# Trip\nPack the **Passport**");
  notes.createNote(first?.id ?? "", "Groceries");
  expect(notes.search("passport").map((n) => n.title)).toEqual(["Trip"]);
  expect(notes.search("")).toEqual([]);
});

test("titles and previews are the text of the first lines", () => {
  expect(plainLine("## **Bold** <u>title</u> \\*x\\*")).toBe("Bold title *x*");
  expect(plainLine("  - [x] done ~~item~~")).toBe("done item");
  expect(plainLine("12. twelfth")).toBe("twelfth");
  expect(headline("\n```\ncode line\n```\n# \nNext")).toEqual([
    "code line",
    "Next",
  ]);
  expect(headline("")).toEqual(["", ""]);
});

test("no fence of a code block is a title or a preview, however long", () => {
  // A longer fence, as the display writes around a line of backticks,
  // and an info string after the opening fence.
  expect(headline("````\n```\n````\nNext")).toEqual(["```", "Next"]);
  expect(headline("```ts\nlet x\n```\nNext")).toEqual(["let x", "Next"]);
  expect(headline("`````\n\n`````\n# Trip\npassport")).toEqual([
    "Trip",
    "passport",
  ]);
});
