import { expect, test } from "bun:test";
import { Bench } from "viewwire/testing";
import { type Requester, Settings } from "wireos";
import declaration from "../settings.json" with { type: "json" };
import { NotesApp } from "../src/app.tsx";
import { MemoryFiles } from "../src/files.ts";
import { Notes } from "../src/notes.ts";
import { NOTES_SETTINGS, newNoteText } from "../src/settings.ts";

/** A system channel that answers settings.get with `values` and passes
 * on the events a test sends. */
class FakeChannel implements Requester {
  private handlers: ((
    method: string,
    params: Record<string, unknown>,
  ) => void)[] = [];
  readonly asked: [string, unknown][] = [];

  constructor(private readonly values: Record<string, unknown>) {}

  async request(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<unknown> {
    this.asked.push([method, params]);
    return method === "settings.get" ? { values: this.values } : {};
  }

  onEvent(
    handler: (method: string, params: Record<string, unknown>) => void,
  ): void {
    this.handlers.push(handler);
  }

  changed(key: string, value: unknown): void {
    for (const handler of this.handlers) {
      handler("settings.changed", { key, value });
    }
  }
}

test("the defaults are the declaration's", () => {
  const declared = Object.fromEntries(
    declaration.settings.map((setting) => [setting.key, setting.default]),
  );
  expect(declared).toEqual(NOTES_SETTINGS);
  expect(declaration.app).toBe("notes");
});

test("a note's body text is of the size the user set, and follows it", async () => {
  const channel = new FakeChannel({ fontSize: 22 });
  const settings = await Settings.load(channel, NOTES_SETTINGS);
  const app = new NotesApp(new Notes(new MemoryFiles()), { settings });
  const bench = new Bench(app, 1000, 700);
  expect(app.bodyFont()).toEqual({ size: 22 });
  bench.tapText("New Note");
  channel.changed("fontSize", 14);
  bench.sync();
  expect(app.bodyFont()).toEqual({ size: 14 });
  // The app is told, and draws again: its note is still there.
  expect(bench.fields().some((field) => field.kind === "Rich")).toBe(true);
});

test("a new note starts with what the user chose", async () => {
  expect(newNoteText("title")).toBe("# ");
  expect(newNoteText("heading")).toBe("## ");
  expect(newNoteText("body")).toBe("");
  // One the app does not know is a title.
  expect(newNoteText("other")).toBe("# ");
  const channel = new FakeChannel({ newNoteStartsWith: "heading" });
  const settings = await Settings.load(channel, NOTES_SETTINGS);
  const bench = new Bench(
    new NotesApp(new Notes(new MemoryFiles()), { settings }),
    1000,
    700,
  );
  bench.tapText("New Note");
  const editor = bench.fields().find((field) => field.kind === "Rich");
  expect(editor?.value).toBe("## ");
});

test("without settings, the defaults", () => {
  const app = new NotesApp(new Notes(new MemoryFiles()));
  expect(app.bodyFont()).toEqual({ size: 16 });
});
