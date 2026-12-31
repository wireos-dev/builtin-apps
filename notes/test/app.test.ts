import { expect, test } from "bun:test";
import { BENCH_CAPABILITIES, Bench, type Drawn } from "viewwire/testing";
import type { MenuArea, MenuEntry } from "wireos";
import { PROTOCOL_VERSION } from "wireos/mcp";
import { Questions } from "../../shared/src/confirm.ts";
import { NotesApp, SYSTEM_MENU } from "../src/app.tsx";
import { MemoryFiles } from "../src/files.ts";
import { ICON_SIZE } from "../src/icons.tsx";
import { Notes } from "../src/notes.ts";
import { notesTools } from "../src/tools.ts";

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

/** Notes on a screen `width` wide: by default a desktop's, whose editor
 * has room for the whole toolbar beside the folders and the list. */
function open(width = 1200) {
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

/** Where the toolbar's checklist button is: around its icon, a ring
 * drawn as a gradient, which only it is. */
function checklistRect(bench: Bench): [number, number, number, number] {
  const ring = bench
    .draw()
    .find(
      (one) =>
        one.kind === "gradient" &&
        one.rect?.[2] === ICON_SIZE &&
        one.cornerRadius === ICON_SIZE / 2,
    );
  if (ring?.rect === undefined) {
    throw new Error("the checklist button is not drawn");
  }
  return ring.rect;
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
  // The text's format, style, and lists are the toolbar's only.
  expect(menu.entries.map((entry) => entry.label)).toEqual(["Note", "Edit"]);
  bench.tapText("New Note");
  bench.tapText("B");
  const [x, y, width, height] = checklistRect(bench);
  bench.tap(x + width / 2, y + height / 2);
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

test("a checked checklist box is drawn in Notes' yellow", () => {
  const { bench } = open();
  bench.tapText("New Note");
  // ACCENT of app.tsx, 0xd9a400, which the display keeps in 32-bit
  // floats.
  const [red, green, blue] = editor(bench).accent;
  expect(red).toBeCloseTo(0xd9 / 255, 6);
  expect(green).toBeCloseTo(0xa4 / 255, 6);
  expect(blue).toBe(0);
});

test("the checklist button is a ring with a check in the toolbar's color", () => {
  const { bench } = open();
  bench.tapText("New Note");
  const [x, y, width, height] = checklistRect(bench);
  const within = (drawn: Drawn) => {
    const [left, top, w, h] = drawn.rect ?? [0, 0, 0, 0];
    return (
      left >= x && top >= y && left + w <= x + width && top + h <= y + height
    );
  };
  const around = (drawn: Drawn) => {
    const [left, top, w, h] = drawn.rect ?? [0, 0, 0, 0];
    return left < x && top < y && left + w > x + width && top + h > y + height;
  };
  // The ring is a gradient clear in the middle.
  const ring = bench
    .draw()
    .find((one) => one.kind === "gradient" && within(one));
  expect(ring?.color?.[3]).toBe(0);
  // The check's two arms, inside the ring, in TEXT of app.tsx, 0x1c1c1e.
  const arms = bench.draw().filter((one) => one.kind === "fill" && within(one));
  expect(arms).toHaveLength(2);
  for (const arm of arms) {
    expect(arm.color?.[0]).toBeCloseTo(0x1c / 255, 6);
  }
  // Held, the button shows the pressed background as the others do:
  // STEP's of shared/src/stepper.tsx, 0xf2f2f7 and 0xdcdce2.
  const button = () =>
    bench
      .draw()
      .filter((one) => one.kind === "fill" && around(one))
      .at(-1)?.color?.[0];
  expect(button()).toBeCloseTo(0xf2 / 255, 6);
  bench.pointer("down", x + width / 2, y + height / 2);
  bench.now += 1000;
  expect(button()).toBeCloseTo(0xdc / 255, 6);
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

/** Presses the middle of `text`, or of the checklist button, and
 * releases it, the editor losing the focus in between, as the display's
 * control does when the canvas is pressed. */
function pressTool(bench: Bench, text: string | "checklist") {
  const [x, y, width, height] =
    text === "checklist" ? checklistRect(bench) : bench.rectOf(text);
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

test("the toolbar shows whenever a note is open, edited or not", () => {
  const { bench, notes, menu } = open();
  const [folder] = notes.folders();
  notes.createNote(folder?.id ?? "", "# Trip\npassport");
  bench.sync();
  bench.tapText("Trip");
  expect(bench.texts()).toContain("B");
  expect(bench.texts()).toContain("Title");
  const top = editor(bench).rect;
  bench.typeInto(editor(bench).layer, "# Trip\npassport\nshirt");
  expect(editor(bench).rect).toEqual(top);
  // A press elsewhere, or the focus going without a press, as an
  // on-screen keyboard dismissed, leaves it.
  bench.tapText("Folders");
  expect(bench.texts()).toContain("B");
  bench.typeInto(editor(bench).layer, "# Trip");
  bench.blurField();
  expect(bench.texts()).toContain("B");
  expect(bench.texts()).toContain("Delete");
  // With no note there is nothing to format.
  menu.pick("note.delete");
  bench.sync();
  expect(bench.texts()).toContain("No Note");
  expect(bench.texts()).not.toContain("B");
});

test("a tool pressed while the note is edited gives the editor the focus back", () => {
  const { bench, notes } = open();
  const [folder] = notes.folders();
  notes.createNote(folder?.id ?? "", "# Trip\npassport");
  bench.sync();
  bench.tapText("Trip");
  bench.typeInto(editor(bench).layer, "# Trip\npassport\nshirt");
  const layer = editor(bench).layer;
  pressTool(bench, "B");
  expect(bench.fieldCommands()).toEqual([[layer, "Bold"]]);
  expect(bench.display.keyboardFocus).toBe(layer);
  // A web display reports the press and the tap at once, and the blur
  // only at its next frame: the app sends the command believing the
  // editor focused, and must ask for the focus all the same.
  const [x, y, width, height] = bench.rectOf("I");
  bench.pointer("down", x + width / 2, y + height / 2);
  bench.display.blurTextField(layer);
  bench.pointer("up", x + width / 2, y + height / 2);
  expect(bench.fieldCommands()).toEqual([[layer, "Italic"]]);
  expect(bench.display.keyboardFocus).toBe(layer);
});

test("a tool pressed while the note is not edited formats it without the focus", () => {
  const { bench, notes } = open();
  const [folder] = notes.folders();
  notes.createNote(folder?.id ?? "", "# Trip\npassport");
  bench.sync();
  bench.tapText("Trip");
  const layer = editor(bench).layer;
  // Never edited: an iPad would bring up its on-screen keyboard for the
  // focus, which formatting does not need.
  pressTool(bench, "Heading");
  expect(bench.fieldCommands()).toEqual([[layer, "Heading"]]);
  expect(bench.display.keyboardFocus).not.toBe(layer);
  // Edited, and then the focus gone without a press, as when an iPad's
  // on-screen keyboard is dismissed.
  bench.typeInto(layer, "# Trip\npassport\nshirt");
  bench.blurField();
  pressTool(bench, "B");
  pressTool(bench, "checklist");
  expect(bench.fieldCommands()).toEqual([
    [layer, "Bold"],
    [layer, "Checklist"],
  ]);
  expect(bench.display.keyboardFocus).not.toBe(layer);
});

/** The last text equal to `text` drawn, the one on top, and the color
 * of what is filled under its middle, as of a button. */
function lastDrawn(bench: Bench, text: string) {
  const drawn = bench.draw();
  const index = drawn.findLastIndex(
    (one) => one.kind === "text" && one.text === text,
  );
  const [x, y, width, height] = drawn[index]?.rect ?? [0, 0, 0, 0];
  const [cx, cy] = [x + width / 2, y + height / 2];
  const fill = drawn
    .slice(0, index)
    .reverse()
    .find(
      ({ kind, rect: [left, top, w, h] = [0, 0, 0, 0] }) =>
        kind === "fill" &&
        cx >= left &&
        cx <= left + w &&
        cy >= top &&
        cy <= top + h,
    )?.color;
  return { center: [cx, cy] as const, fill };
}

test("an agent's change is asked of the user first, over the notes", async () => {
  const questions = new Questions();
  const notes = new Notes(new MemoryFiles());
  const bench = new Bench(new NotesApp(notes, { questions }), 1000, 700);
  const tools = notesTools(notes, "0.9.0", { confirm: questions.ask });
  const call = (name: string, args: Record<string, unknown>) =>
    tools.handle({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name,
        arguments: args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }) as Promise<{ result: { isError: boolean } }>;
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
  /** Taps the button `text` on top, that of the question. */
  const tapLast = (text: string) => {
    const [x, y] = lastDrawn(bench, text).center;
    bench.tap(x, y);
  };

  const made = call("create_note", { markdown: "# Groceries\n- Milk" });
  await settled();
  bench.sync();
  expect(bench.texts()).toContain("Add this note?");
  expect(bench.texts()).toContain("Groceries");
  expect(bench.texts()).toContain("In Notes");
  // A tap beside the card answers nothing.
  bench.tap(10, 690);
  expect(bench.texts()).toContain("Add this note?");
  expect(notes.listNotes()).toEqual([]);
  tapLast("Add");
  expect((await made).result.isError).toBe(false);
  bench.sync();
  expect(bench.texts()).not.toContain("Add this note?");
  const [note] = notes.listNotes();
  const id = note?.id ?? "";

  const declined = call("delete_note", { id });
  await settled();
  bench.sync();
  expect(bench.texts()).toContain("Delete this note?");
  const [red, green] = lastDrawn(bench, "Delete").fill ?? [];
  expect(red).toBeGreaterThan((green ?? 1) * 2);
  tapLast("Cancel");
  expect((await declined).result.isError).toBe(true);
  bench.sync();
  expect(bench.texts()).not.toContain("Delete this note?");
  expect(notes.getNote(id)).toBeDefined();

  const deleted = call("delete_note", { id });
  await settled();
  bench.sync();
  tapLast("Delete");
  expect((await deleted).result.isError).toBe(false);
  bench.sync();
  expect(bench.texts()).not.toContain("Delete this note?");
  expect(notes.getNote(id)).toBeUndefined();
  expect(bench.texts()).toContain("No Notes");
});

/** Whether every text drawn, and every button's fill, is within the
 * screen's `width`. */
function fitsWidth(bench: Bench, width: number): boolean {
  return bench
    .draw()
    .every(({ rect: [x, , w] = [0, 0, 0, 0] }) => x >= 0 && x + w <= width);
}

/** The height of the button under the middle of `text`. */
function buttonHeight(bench: Bench, text: string): number | undefined {
  const [x, y, width, height] = bench.rectOf(text);
  const [cx, cy] = [x + width / 2, y + height / 2];
  return bench
    .draw()
    .filter(
      ({ kind, cornerRadius, rect: [left, top, w, h] = [0, 0, 0, 0] }) =>
        kind === "fill" &&
        (cornerRadius ?? 0) > 0 &&
        cx >= left &&
        cx <= left + w &&
        cy >= top &&
        cy <= top + h,
    )
    .at(-1)?.rect?.[3];
}

for (const width of [390, 320]) {
  test(`on a phone ${width} wide every command fits, behind Aa`, () => {
    const { bench } = open(width);
    bench.tapText("New Note");
    // One row: the back button, Aa, the checklist, and Delete.
    expect(bench.texts()).toContain("Aa");
    expect(bench.texts()).toContain("Delete");
    expect(bench.texts()).not.toContain("Title");
    expect(bench.texts()).not.toContain("B");
    checklistRect(bench);
    expect(fitsWidth(bench, width)).toBe(true);
    // TOUCH_TOOLBAR_HEIGHT of app.tsx: 44, the least touch target of
    // Apple's Human Interface Guidelines.
    expect(buttonHeight(bench, "Aa")).toBe(44);
    expect(buttonHeight(bench, "Delete")).toBe(44);

    bench.tapText("Aa");
    const panel = [
      "Title",
      "Heading",
      "Subheading",
      "Body",
      "Monospaced",
      "B",
      "I",
      "U",
      "S",
      "•",
      "–",
      "1.",
      "⇤",
      "⇥",
    ];
    for (const text of panel) {
      expect(bench.texts()).toContain(text);
      expect(buttonHeight(bench, text)).toBe(44);
    }
    expect(fitsWidth(bench, width)).toBe(true);
    bench.tapText("Subheading");
    bench.tapText("⇥");
    const [x, y, w, h] = checklistRect(bench);
    bench.tap(x + w / 2, y + h / 2);
    bench.sync();
    const layer = editor(bench).layer;
    expect(bench.fieldCommands()).toEqual([
      [layer, "Subheading"],
      [layer, "Indent"],
      [layer, "Checklist"],
    ]);
    // Aa again puts the panel away.
    bench.tapText("Aa");
    expect(bench.texts()).not.toContain("Title");
  });
}

test("an editor too narrow beside the lists has the phone's toolbar, of the usual height", () => {
  const { bench } = open(1000);
  bench.tapText("New Note");
  expect(bench.texts()).toContain("Aa");
  expect(bench.texts()).not.toContain("Title");
  // TOOLBAR_HEIGHT of app.tsx: no touch target off a phone.
  expect(buttonHeight(bench, "Aa")).toBe(30);
  bench.tapText("Aa");
  expect(buttonHeight(bench, "Title")).toBe(30);
});

test("Aa puts the keyboard away, and the panel's tools leave it away", () => {
  const { bench, notes } = open(390);
  const [folder] = notes.folders();
  notes.createNote(folder?.id ?? "", "# Trip\npassport");
  bench.sync();
  bench.tapText("Trip");
  const layer = editor(bench).layer;
  bench.typeInto(layer, "# Trip\npassport\nshirt");
  pressTool(bench, "Aa");
  pressTool(bench, "B");
  pressTool(bench, "Heading");
  expect(bench.fieldCommands()).toEqual([
    [layer, "Bold"],
    [layer, "Heading"],
  ]);
  expect(bench.display.keyboardFocus).not.toBe(layer);
});

test("the editor keeps its field when the panel of formats opens and closes", () => {
  const { bench } = open(390);
  bench.tapText("New Note");
  const layer = editor(bench).layer;
  bench.tapText("Aa");
  expect(editor(bench).layer).toBe(layer);
  bench.tapText("Aa");
  expect(editor(bench).layer).toBe(layer);
});

test("on a narrow screen the editor has no background of the search field", () => {
  const { bench, notes } = open(390);
  const [folder] = notes.folders();
  notes.createNote(folder?.id ?? "", "# Trip\npassport");
  bench.sync();
  bench.tapText("Trip");
  // FIELD of app.tsx, 0xeeeef2, the search field's background, which
  // nothing in the editor's pane has.
  const near = (value: number | undefined, byte: number) =>
    Math.abs((value ?? 0) - byte / 255) < 1e-6;
  const field = bench
    .draw()
    .filter(
      ({ kind, color = [] }) =>
        kind === "fill" && near(color[0], 0xee) && near(color[2], 0xf2),
    );
  expect(field).toEqual([]);
});
