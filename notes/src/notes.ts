// The notes and their folders, and what can be done with them, apart
// from how they are shown: no viewwire here. Every operation takes and
// returns plain values that JSON can carry, so that an MCP server can
// offer them as they are.
//
// A folder is a directory, which holds its UUID in a file `.id`; a note
// is a Markdown file in one, named for its UUID: `Work/Plans/<id>.md`.

import type { Files } from "./files.ts";

export interface Folder {
  /** A UUID, which never changes. */
  readonly id: string;
  readonly name: string;
  /** The folder it is in, or null at the top. */
  readonly parentId: string | null;
  /** How many notes it holds itself. */
  readonly noteCount: number;
}

/** A note as a list shows it. */
export interface NoteSummary {
  /** A UUID, which never changes. */
  readonly id: string;
  readonly folderId: string;
  /** Its first line, without the Markdown, or `""`. */
  readonly title: string;
  /** The line of text after it, without the Markdown, or `""`. */
  readonly preview: string;
  readonly created: number;
  readonly updated: number;
}

export interface Note extends NoteSummary {
  /** The note, in the Markdown of ViewWire's rich text. */
  readonly markdown: string;
}

export interface NotesChange {
  readonly kind: "created" | "updated" | "deleted";
  readonly what: "note" | "folder";
  readonly id: string;
}

export class NotesError extends Error {
  constructor(
    readonly code: "invalid" | "notFound",
    message: string,
  ) {
    super(message);
  }
}

export const MAX_NOTE_LENGTH = 1 << 20;
export const MAX_FOLDER_NAME = 255;
export const MAX_SEARCH_RESULTS = 200;
const ID_FILE = ".id";
const EXTENSION = ".md";

export interface NotesOptions {
  readonly newId?: () => string;
  /** The name of the folder made when there is none. */
  readonly firstFolder?: string;
}

/** The notes in `files`. */
export class Notes {
  private readonly newId: () => string;
  private readonly listeners = new Set<(change: NotesChange) => void>();

  constructor(
    private readonly files: Files,
    options: NotesOptions = {},
  ) {
    this.newId = options.newId ?? (() => crypto.randomUUID());
    if (this.folders().length === 0) {
      this.createFolder(options.firstFolder ?? "Notes");
    }
  }

  onChange(listener: (change: NotesChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Every folder, each before those in it, in order of name. */
  folders(): Folder[] {
    const found: Folder[] = [];
    const walk = (path: string, parentId: string | null) => {
      const directories = this.files
        .list(path)
        .filter((entry) => entry.kind === "directory")
        .sort((a, b) => a.name.localeCompare(b.name));
      for (const { name } of directories) {
        const child = join(path, name);
        const id = this.files.read(join(child, ID_FILE));
        if (id === undefined) {
          continue;
        }
        const noteCount = this.noteFiles(child).length;
        found.push({ id, name, parentId, noteCount });
        walk(child, id);
      }
    };
    walk("", null);
    return found;
  }

  createFolder(name: string, parentId: string | null = null): Folder {
    const parent = parentId === null ? "" : this.folderPath(parentId);
    const path = join(parent, this.freeName(parent, checkFolderName(name)));
    const id = this.newId();
    this.files.makeDirectory(path);
    this.files.write(join(path, ID_FILE), id);
    this.changed("created", "folder", id);
    return this.folder(id);
  }

  renameFolder(id: string, name: string): Folder {
    const path = this.folderPath(id);
    const parent = path.split("/").slice(0, -1).join("/");
    const wanted = checkFolderName(name);
    if (wanted !== basename(path)) {
      this.files.move(path, join(parent, this.freeName(parent, wanted)));
      this.changed("updated", "folder", id);
    }
    return this.folder(id);
  }

  /** Moves a folder into another, or to the top with null. */
  moveFolder(id: string, parentId: string | null): Folder {
    const path = this.folderPath(id);
    const parent = parentId === null ? "" : this.folderPath(parentId);
    if (`${parent}/`.startsWith(`${path}/`)) {
      throw new NotesError("invalid", "a folder cannot go into itself");
    }
    this.files.move(path, join(parent, this.freeName(parent, basename(path))));
    this.changed("updated", "folder", id);
    return this.folder(id);
  }

  /** Deletes a folder with every note and folder in it. The last folder
   * at the top is not deleted. */
  deleteFolder(id: string): boolean {
    const folders = this.folders();
    const folder = folders.find((one) => one.id === id);
    if (folder === undefined) {
      return false;
    }
    if (
      folder.parentId === null &&
      folders.filter((one) => one.parentId === null).length === 1
    ) {
      throw new NotesError("invalid", "the last folder is kept");
    }
    this.files.remove(this.folderPath(id));
    this.changed("deleted", "folder", id);
    return true;
  }

  /** The notes in a folder, or in every folder with null, the latest
   * changed first. */
  listNotes(folderId: string | null = null): NoteSummary[] {
    const folders =
      folderId === null ? this.folders() : [this.folder(folderId)];
    return folders
      .flatMap((folder) => {
        const path = this.folderPath(folder.id);
        return this.noteFiles(path).map((name) =>
          this.summary(path, folder.id, name),
        );
      })
      .sort((a, b) => b.updated - a.updated || a.id.localeCompare(b.id));
  }

  getNote(id: string): Note | undefined {
    const found = this.findNote(id);
    if (found === undefined) {
      return undefined;
    }
    const [path, folderId] = found;
    const summary = this.summary(parentOf(path), folderId, basename(path));
    return { ...summary, markdown: this.files.read(path) ?? "" };
  }

  createNote(folderId: string, markdown = ""): Note {
    const path = join(this.folderPath(folderId), `${this.newId()}${EXTENSION}`);
    this.files.write(path, checkMarkdown(markdown));
    const note = this.note(path);
    this.changed("created", "note", note.id);
    return note;
  }

  updateNote(id: string, markdown: string): Note {
    const [path] = this.notePath(id);
    if (this.files.read(path) !== markdown) {
      this.files.write(path, checkMarkdown(markdown));
      this.changed("updated", "note", id);
    }
    return this.note(path);
  }

  moveNote(id: string, folderId: string): Note {
    const [path] = this.notePath(id);
    const to = join(this.folderPath(folderId), basename(path));
    if (to !== path) {
      this.files.move(path, to);
      this.changed("updated", "note", id);
    }
    return this.note(to);
  }

  deleteNote(id: string): boolean {
    const found = this.findNote(id);
    if (found === undefined) {
      return false;
    }
    this.files.remove(found[0]);
    this.changed("deleted", "note", id);
    return true;
  }

  /** The notes that hold `text`, ignoring case, the latest changed
   * first. */
  search(text: string, limit = 50): NoteSummary[] {
    const query = text.trim().toLocaleLowerCase();
    if (query === "") {
      return [];
    }
    return this.listNotes()
      .filter(
        (summary) =>
          (this.getNote(summary.id)?.markdown ?? "")
            .toLocaleLowerCase()
            .includes(query) ||
          summary.title.toLocaleLowerCase().includes(query),
      )
      .slice(0, Math.min(Math.max(limit, 1), MAX_SEARCH_RESULTS));
  }

  private folder(id: string): Folder {
    const folder = this.folders().find((one) => one.id === id);
    if (folder === undefined) {
      throw new NotesError("notFound", `there is no folder ${id}`);
    }
    return folder;
  }

  private folderPath(id: string): string {
    const walk = (path: string): string | undefined => {
      for (const entry of this.files.list(path)) {
        if (entry.kind !== "directory") {
          continue;
        }
        const child = join(path, entry.name);
        if (this.files.read(join(child, ID_FILE)) === id) {
          return child;
        }
        const found = walk(child);
        if (found !== undefined) {
          return found;
        }
      }
      return undefined;
    };
    const path = walk("");
    if (path === undefined) {
      throw new NotesError("notFound", `there is no folder ${id}`);
    }
    return path;
  }

  private noteFiles(path: string): string[] {
    return this.files
      .list(path)
      .filter(
        (entry) => entry.kind === "file" && entry.name.endsWith(EXTENSION),
      )
      .map((entry) => entry.name);
  }

  private findNote(id: string): [path: string, folderId: string] | undefined {
    const name = `${id}${EXTENSION}`;
    for (const folder of this.folders()) {
      const path = join(this.folderPath(folder.id), name);
      if (this.files.read(path) !== undefined) {
        return [path, folder.id];
      }
    }
    return undefined;
  }

  private notePath(id: string): [path: string, folderId: string] {
    const found = this.findNote(id);
    if (found === undefined) {
      throw new NotesError("notFound", `there is no note ${id}`);
    }
    return found;
  }

  private note(path: string): Note {
    const id = basename(path).slice(0, -EXTENSION.length);
    const note = this.getNote(id);
    if (note === undefined) {
      throw new NotesError("notFound", `there is no note ${id}`);
    }
    return note;
  }

  private summary(
    directory: string,
    folderId: string,
    name: string,
  ): NoteSummary {
    const path = join(directory, name);
    const [title, preview] = headline(this.files.read(path) ?? "");
    const times = this.files.times(path);
    return {
      id: name.slice(0, -EXTENSION.length),
      folderId,
      title,
      preview,
      created: times?.created ?? 0,
      updated: times?.modified ?? 0,
    };
  }

  /** `name`, or with a number after it if a folder in `parent` has it. */
  private freeName(parent: string, name: string): string {
    const taken = new Set(this.files.list(parent).map((entry) => entry.name));
    let free = name;
    for (let count = 2; taken.has(free); count += 1) {
      free = `${name} ${count}`;
    }
    return free;
  }

  private changed(
    kind: NotesChange["kind"],
    what: NotesChange["what"],
    id: string,
  ): void {
    for (const listener of [...this.listeners]) {
      listener({ kind, what, id });
    }
  }
}

function join(directory: string, name: string): string {
  return directory === "" ? name : `${directory}/${name}`;
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function parentOf(path: string): string {
  return path.slice(0, Math.max(path.lastIndexOf("/"), 0));
}

/** `name` trimmed, as a folder's name; throws a `NotesError` if it
 * cannot be one. */
export function checkFolderName(name: unknown): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (
    trimmed === "" ||
    trimmed.length > MAX_FOLDER_NAME ||
    trimmed.startsWith(".") ||
    /[/\\]/u.test(trimmed) ||
    [...trimmed].some((c) => c.charCodeAt(0) < 0x20)
  ) {
    throw new NotesError(
      "invalid",
      "a folder's name is 1 to 255 characters, without / or \\, not starting with a dot",
    );
  }
  return trimmed;
}

/** `markdown`, as a note; throws a `NotesError` if it cannot be one. */
export function checkMarkdown(markdown: unknown): string {
  if (typeof markdown !== "string" || markdown.length > MAX_NOTE_LENGTH) {
    throw new NotesError("invalid", "a note is text of at most 1 MiB");
  }
  return markdown;
}

/** The text of a line of the notes' Markdown, without its markup. */
export function plainLine(line: string): string {
  const block = line
    .replace(/^#{1,3} /u, "")
    .replace(/^ *(?:- \[[ x]\] |\* |- |\d+\. )/u, "");
  let text = "";
  for (let index = 0; index < block.length; index += 1) {
    const rest = block.slice(index);
    if (rest.startsWith("\\") && rest.length > 1) {
      text += rest[1];
      index += 1;
    } else if (rest.startsWith("<u>")) {
      index += 2;
    } else if (rest.startsWith("</u>")) {
      index += 3;
    } else if (rest.startsWith("~~")) {
      index += 1;
    } else if (rest[0] !== "*") {
      text += rest[0];
    }
  }
  return text.trim();
}

/** A fence of a code block: three backticks or more, as CommonMark's,
 * and, on the line that opens the block, an info string after them. */
const FENCE = /^(`{3,})([^`]*)$/;

/** The lines of `markdown` without the fences of its code blocks. A
 * block is closed by a fence at least as long as the one that opened
 * it, with nothing after it, so a line of fewer backticks in it, which
 * the display writes with a longer fence around it, is its text. */
function withoutFences(markdown: string): string[] {
  const lines: string[] = [];
  let open = 0;
  for (const line of markdown.split("\n")) {
    const fence = FENCE.exec(line);
    const length = fence?.[1]?.length ?? 0;
    if (open === 0 && fence !== null) {
      open = length;
    } else if (open > 0 && length >= open && fence?.[2]?.trim() === "") {
      open = 0;
    } else {
      lines.push(line);
    }
  }
  return lines;
}

/** The first line of text of `markdown` and the one after it. */
export function headline(markdown: string): [title: string, preview: string] {
  const lines = withoutFences(markdown)
    .map(plainLine)
    .filter((line) => line !== "");
  return [lines[0] ?? "", lines[1] ?? ""];
}
