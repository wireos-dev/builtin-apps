import { expect, test } from "bun:test";
import { BENCH_CAPABILITIES, Bench } from "viewwire/testing";
import type { MenuArea, MenuEntry } from "wireos";
import { NotesApp, SYSTEM_MENU } from "../src/app.tsx";
import { MemoryFiles } from "../src/files.ts";
import { Notes } from "../src/notes.ts";

/** The system menu as a test sees it: what was set, and a pick. */
class FakeMenu implements MenuArea {
  entries: readonly MenuEntry[] = [];
  private handler: ((id: string) => void) | undefined;

  async set(entries: readonly MenuEntry[]): Promise<void> {
    this.entries = entries;
  }

  onPicked(handler: (id: string) => void): void {
    this.handler = handler;
  }

  pick(id: string): void {
    this.handler?.(id);
  }
}

function open(width = 1000) {
  const notes = new Notes(new MemoryFiles());
  const menu = new FakeMenu();
  const bench = new Bench(new NotesApp(notes, { menu }), width, 700);
  bench.capabilities({
    ...BENCH_CAPABILITIES,
    timeZone: "Asia/Taipei",
    locale: "en-US",
  });
  return { bench, notes, menu };
}

function editor(bench: Bench) {
  const field = bench.fields().find((one) => one.kind === "Rich");
  if (field === undefined) {
    throw new Error("no editor");
  }
  return field;
}

test("a new note is written in the editor and listed by its first line", () => {
  const { bench, notes } = open();
  expect(bench.texts()).toContain("No Notes");
  bench.tapText("New Note");
  expect(editor(bench).value).toBe("# ");
  bench.typeInto(editor(bench).layer, "# Trip\n- [ ] passport\n* <u>shirt</u>");
  const [summary] = notes.listNotes();
  expect(summary).toMatchObject({ title: "Trip", preview: "passport" });
  expect(notes.getNote(summary?.id ?? "")?.markdown).toBe(
    "# Trip\n- [ ] passport\n* <u>shirt</u>",
  );
  expect(bench.texts()).toContain("Trip");
  expect(bench.texts()).toContain("passport");
  // The folder counts it.
  expect(bench.texts()).toContain("1");
});

test("the toolbar and the system menu format the note", () => {
  const { bench, menu } = open();
  expect(menu.entries).toEqual(SYSTEM_MENU);
  bench.tapText("New Note");
  bench.tapText("B");
  menu.pick("checklist");
  bench.sync();
  const layer = editor(bench).layer;
  expect(bench.fieldCommands()).toEqual([
    [layer, "Bold"],
    [layer, "Checklist"],
  ]);
  menu.pick("note.new");
  bench.sync();
  expect(
    bench.texts().filter((text) => text === "New Note").length,
  ).toBeGreaterThan(1);
});

test("a note left empty goes away", () => {
  const { bench, notes } = open();
  bench.tapText("New Note");
  bench.typeInto(editor(bench).layer, "# Kept");
  bench.tapText("New Note");
  expect(notes.listNotes().length).toBe(2);
  bench.tapText("Kept");
  expect(notes.listNotes().map((note) => note.title)).toEqual(["Kept"]);
});

test("folders are made, nested, renamed, and deleted", () => {
  const { bench, notes } = open();
  bench.tapText("New Folder");
  bench.typeInto("Name", "Work");
  bench.submit();
  expect(notes.folders().map((f) => f.name)).toEqual(["Notes", "Work"]);
  bench.tapText("New Folder");
  bench.typeInto("Name", "Plans");
  bench.tapText("Inside “Work”");
  bench.tapText("Save");
  const work = notes.folders().find((f) => f.name === "Work");
  expect(notes.folders().find((f) => f.name === "Plans")?.parentId).toBe(
    work?.id ?? "",
  );
  // Collapsing Work hides Plans.
  bench.tapText("Work");
  bench.tapText("▾");
  expect(bench.texts()).not.toContain("Plans");
  bench.tapText("▸");
  bench.tapText("Plans");
  expect(bench.texts()).toContain("No Note");
  bench.tapText("Rename");
  bench.typeInto("Plans", "Ideas");
  bench.submit();
  expect(bench.texts()).toContain("Ideas");
  bench.tapText("Work");
  bench.tapText("Delete");
  // The sheet's own button is drawn last, over the rest.
  const [x, y, width, height] = bench
    .draw()
    .filter((one) => one.kind === "text" && one.text === "Delete")
    .at(-1)?.rect ?? [0, 0, 0, 0];
  bench.tap(x + width / 2, y + height / 2);
  expect(notes.folders().map((f) => f.name)).toEqual(["Notes"]);
});

test("search finds notes in every folder", () => {
  const { bench, notes } = open();
  const [first] = notes.folders();
  const work = notes.createFolder("Work");
  notes.createNote(first?.id ?? "", "# Groceries\neggs");
  notes.createNote(work.id, "# Meeting\nbring eggs");
  bench.sync();
  bench.typeInto("Search", "EGGS");
  expect(bench.texts()).toContain("Groceries");
  expect(bench.texts()).toContain("Meeting");
});

test("a narrow screen shows one pane at a time", () => {
  const { bench } = open(400);
  expect(bench.texts()).not.toContain("Folders");
  bench.tapText("‹ Folders");
  expect(bench.texts()).toContain("Folders");
  bench.tapText("Notes");
  bench.tapText("New Note");
  expect(bench.texts()).toContain("‹ Notes");
  expect(bench.fields().some((field) => field.kind === "Rich")).toBe(true);
});

/** Presses the middle of `text` and releases it, the editor losing the
 * focus in between, as the display's control does when the canvas is
 * pressed. */
function pressTool(bench: Bench, text: string) {
  const [x, y, width, height] = bench.rectOf(text);
  bench.pointer("down", x + width / 2, y + height / 2);
  bench.blurField();
  bench.pointer("up", x + width / 2, y + height / 2);
}

test("a second tool works while the editor has not the focus back", () => {
  const { bench, notes } = open();
  const [folder] = notes.folders();
  notes.createNote(folder?.id ?? "", "# Trip\npassport");
  bench.sync();
  bench.tapText("Trip");
  bench.typeInto(editor(bench).layer, "# Trip\npassport\nshirt");
  // The display has not given the editor the focus back after the
  // first command when the second tool is pressed: the toolbar shows
  // for the press on it, and must not go away under it.
  pressTool(bench, "B");
  pressTool(bench, "I");
  expect(bench.fieldCommands()).toEqual([
    [editor(bench).layer, "Bold"],
    [editor(bench).layer, "Italic"],
  ]);
});

test("the toolbar shows only while the note is edited", () => {
  const { bench, notes } = open();
  const [folder] = notes.folders();
  notes.createNote(folder?.id ?? "", "# Trip\npassport");
  bench.sync();
  bench.tapText("Trip");
  expect(bench.texts()).not.toContain("B");
  expect(bench.texts()).not.toContain("Title");
  const top = editor(bench).rect;
  // Typing into it focuses it.
  bench.typeInto(editor(bench).layer, "# Trip\npassport\nshirt");
  expect(bench.texts()).toContain("B");
  expect(bench.texts()).toContain("Title");
  // The note stays where it was.
  expect(editor(bench).rect).toEqual(top);
  // A press on the toolbar takes the focus, but the toolbar stays for the
  // command, which gives it back.
  pressTool(bench, "B");
  expect(bench.fieldCommands()).toEqual([[editor(bench).layer, "Bold"]]);
  expect(bench.texts()).toContain("B");
  // A press elsewhere hides it.
  bench.tapText("Folders");
  expect(bench.texts()).not.toContain("B");
  // The focus going without a press hides it too.
  bench.typeInto(editor(bench).layer, "# Trip");
  bench.blurField();
  expect(bench.texts()).not.toContain("B");
  expect(bench.texts()).toContain("Delete");
});
