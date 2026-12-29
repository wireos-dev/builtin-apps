// The notes' operations as MCP tools, for an AI agent that reaches the
// notes through the system (WireOS's design decision 30). The arguments
// are checked against each tool's schema before its handler runs, and
// again by the notes themselves. A tool that changes the notes asks the
// user first, once its arguments are found valid.
//
// A message on the system channel is at most 64 KiB, and a note may be
// 1 MiB, so a note is read in parts of READ_LENGTH characters, and
// written in parts of WRITE_LENGTH: replaced with the first, and
// appended to with the rest.

import { McpServer, type ObjectSchema, ToolError } from "wireos/mcp";
import type { Confirm, Question } from "../../shared/src/confirm.ts";
import {
  MAX_FOLDER_NAME,
  MAX_SEARCH_RESULTS,
  type NoteSummary,
  type Notes,
  NotesError,
  checkFolderName,
  checkMarkdown,
  headline,
} from "./notes.ts";

/** The most characters of a note that one read returns. Each may take
 * up to 13 bytes in a response, which holds the result twice, once as
 * JSON in text, so 4096 fit in a message of the channel. */
export const READ_LENGTH = 4096;
/** The most characters of Markdown that one write takes. */
export const WRITE_LENGTH = 8192;
/** The most characters of a note's title or preview in a list. */
export const SUMMARY_LENGTH = 100;
/** The most notes a list returns. */
export const MAX_LISTED = 100;

/** A note as a list shows it to the agent: its times as ISO 8601
 * text. */
export interface ShownSummary {
  readonly id: string;
  readonly folderId: string;
  /** Its first line, without the Markdown, cut to SUMMARY_LENGTH. */
  readonly title: string;
  /** The line after it, without the Markdown, cut to SUMMARY_LENGTH. */
  readonly preview: string;
  readonly created: string;
  readonly updated: string;
}

function cut(text: string): string {
  return text.length <= SUMMARY_LENGTH
    ? text
    : `${text.slice(0, SUMMARY_LENGTH - 1)}…`;
}

function shown(summary: NoteSummary): ShownSummary {
  const { id, folderId, title, preview, created, updated } = summary;
  return {
    id,
    folderId,
    title: cut(title),
    preview: cut(preview),
    created: new Date(created).toISOString(),
    updated: new Date(updated).toISOString(),
  };
}

const NOTE_ID = {
  type: "string",
  format: "uuid",
  description: "The note's ID.",
} as const;
const FOLDER_ID = {
  type: "string",
  format: "uuid",
  description: "The folder's ID.",
} as const;
const MARKDOWN = {
  type: "string",
  maxLength: WRITE_LENGTH,
  description: `Markdown: headings, lists, checklists, bold, italic, underline (<u>), strikethrough, and code blocks. At most ${WRITE_LENGTH} characters; append_to_note adds more.`,
} as const;
const LIMIT = {
  type: "integer",
  minimum: 1,
  maximum: MAX_LISTED,
  description: "The most notes to return; 50 if left out.",
} as const;

const NOTES_OUT: ObjectSchema = {
  type: "object",
  properties: {
    notes: {
      type: "array",
      items: { type: "object", additionalProperties: true },
    },
  },
  required: ["notes"],
};

/** Runs `operation`, reporting the notes' refusals to the agent. */
function reported<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof NotesError) {
      throw new ToolError(error.message);
    }
    throw error;
  }
}

/** How many lines `markdown` has, in words: "1 line", "3 lines". */
export function lineCount(markdown: string): string {
  const count = markdown === "" ? 0 : markdown.split("\n").length;
  return `${count} ${count === 1 ? "line" : "lines"}`;
}

/** What the notes' tools need beyond the notes. */
export interface NotesToolsOptions {
  /** Asks the user before a change; without it, changes are made at
   * once. */
  readonly confirm?: Confirm;
}

/** An MCP server with the notes' tools. */
export function notesTools(
  notes: Notes,
  version: string,
  options: NotesToolsOptions = {},
): McpServer {
  /** A note's title as the list shows it. */
  const titled = (title: string) => (title === "" ? "New Note" : cut(title));
  /** The folder `id` by the names of those it is in: "Work › Plans". */
  const where = (id: string | null): string => {
    const folders = notes.folders();
    const names: string[] = [];
    for (let at = id; at !== null;) {
      const folder = folders.find((one) => one.id === at);
      if (folder === undefined) {
        throw new ToolError(`there is no folder ${at}`);
      }
      names.unshift(folder.name);
      at = folder.parentId;
    }
    return names.join(" › ");
  };
  /** The note `id`, or the error that there is none. */
  const noteOf = (id: string) => {
    const note = notes.getNote(id);
    if (note === undefined) {
      throw new ToolError(`there is no note ${id}`);
    }
    return note;
  };
  /** Asks `question`, and throws if the user declines `what`. */
  const confirmed = async (question: Question, what: string) => {
    if (options.confirm !== undefined && !(await options.confirm(question))) {
      throw new ToolError(`The user declined: ${what}`);
    }
  };
  /** The note `id` as read_note shows it, from `offset`. */
  const read = (id: string, offset = 0) => {
    const note = notes.getNote(id);
    if (note === undefined) {
      throw new ToolError(`there is no note ${id}`);
    }
    if (offset > note.markdown.length) {
      throw new ToolError(
        `the note has ${note.markdown.length} characters, fewer than offset`,
      );
    }
    const markdown = note.markdown.slice(offset, offset + READ_LENGTH);
    return {
      ...shown(note),
      markdown,
      offset,
      length: note.markdown.length,
      ...(offset + markdown.length < note.markdown.length
        ? { next: offset + markdown.length }
        : {}),
    };
  };
  return new McpServer({
    name: "notes",
    version,
    instructions:
      "The user's notes, in Markdown, in folders. A long note is read in parts: call read_note again with offset set to next.",
  })
    .tool(
      {
        name: "list_folders",
        title: "List folders",
        description:
          "Every folder, each before those in it, in order of name, with how many notes it holds itself.",
        inputSchema: { type: "object", properties: {} },
        outputSchema: {
          type: "object",
          properties: {
            folders: {
              type: "array",
              items: { type: "object", additionalProperties: true },
            },
          },
          required: ["folders"],
        },
        annotations: { readOnlyHint: true },
      },
      () => ({ folders: notes.folders() }),
    )
    .tool(
      {
        name: "list_notes",
        title: "List notes",
        description:
          "The notes in a folder, or in every folder if folderId is left out, the latest changed first.",
        inputSchema: {
          type: "object",
          properties: { folderId: FOLDER_ID, limit: LIMIT },
        },
        outputSchema: NOTES_OUT,
        annotations: { readOnlyHint: true },
      },
      (args) => {
        const { folderId, limit } = args as {
          folderId?: string;
          limit?: number;
        };
        const all = reported(() => notes.listNotes(folderId ?? null));
        return {
          notes: all.slice(0, limit ?? 50).map(shown),
          total: all.length,
        };
      },
    )
    .tool(
      {
        name: "search_notes",
        title: "Search notes",
        description:
          "The notes that hold the text, ignoring case, the latest changed first.",
        inputSchema: {
          type: "object",
          properties: {
            text: { type: "string", minLength: 1, maxLength: 256 },
            limit: {
              ...LIMIT,
              maximum: Math.min(MAX_LISTED, MAX_SEARCH_RESULTS),
            },
          },
          required: ["text"],
        },
        outputSchema: NOTES_OUT,
        annotations: { readOnlyHint: true },
      },
      (args) => {
        const { text, limit } = args as { text: string; limit?: number };
        return { notes: notes.search(text, limit).map(shown) };
      },
    )
    .tool(
      {
        name: "read_note",
        title: "Read a note",
        description: `A note's Markdown, at most ${READ_LENGTH} characters from offset, and its length; next, if given, is the offset of the rest.`,
        inputSchema: {
          type: "object",
          properties: {
            id: NOTE_ID,
            offset: {
              type: "integer",
              minimum: 0,
              description: "The first character to read; 0 if left out.",
            },
          },
          required: ["id"],
        },
        annotations: { readOnlyHint: true },
      },
      (args) => {
        const { id, offset } = args as { id: string; offset?: number };
        return read(id, offset);
      },
    )
    .tool(
      {
        name: "create_note",
        title: "Create a note",
        description:
          "Makes a note in a folder, or in the first folder if folderId is left out. Its first line is its title.",
        inputSchema: {
          type: "object",
          properties: { folderId: FOLDER_ID, markdown: MARKDOWN },
          required: ["markdown"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
        asksUser: true,
      },
      async (args) => {
        const { folderId, markdown } = args as {
          folderId?: string;
          markdown: string;
        };
        const folder = folderId ?? notes.folders()[0]?.id;
        if (folder === undefined) {
          throw new ToolError("there is no folder");
        }
        const inFolder = where(folder);
        reported(() => checkMarkdown(markdown));
        const title = titled(headline(markdown)[0]);
        await confirmed(
          {
            title: "Add this note?",
            details: [title, `In ${inFolder}`],
            confirm: "Add",
            destructive: false,
          },
          `add the note ${JSON.stringify(title)}`,
        );
        return read(reported(() => notes.createNote(folder, markdown)).id);
      },
    )
    .tool(
      {
        name: "update_note",
        title: "Replace a note",
        description:
          "Replaces a note's Markdown with what is given. To write a note longer than one call takes, replace it with the first part and append the rest.",
        inputSchema: {
          type: "object",
          properties: { id: NOTE_ID, markdown: MARKDOWN },
          required: ["id", "markdown"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
        },
        asksUser: true,
      },
      async (args) => {
        const { id, markdown } = args as { id: string; markdown: string };
        const note = noteOf(id);
        reported(() => checkMarkdown(markdown));
        const [was, will] = [titled(note.title), titled(headline(markdown)[0])];
        await confirmed(
          {
            title: "Change this note?",
            details: [
              was === will ? was : `${was} → ${will}`,
              `In ${where(note.folderId)}`,
              `${lineCount(note.markdown)} → ${lineCount(markdown)}`,
            ],
            confirm: "Save",
            destructive: false,
          },
          `change the note ${JSON.stringify(was)}`,
        );
        return read(reported(() => notes.updateNote(id, markdown)).id);
      },
    )
    .tool(
      {
        name: "append_to_note",
        title: "Append to a note",
        description:
          "Adds Markdown at the end of a note, on a line of its own: after a line break if the note does not end with one. Shows the note from where the addition begins.",
        inputSchema: {
          type: "object",
          properties: { id: NOTE_ID, markdown: MARKDOWN },
          required: ["id", "markdown"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
        asksUser: true,
      },
      async (args) => {
        const { id, markdown } = args as { id: string; markdown: string };
        /** The note as it is now, to be added to after its last line. */
        const before = () => {
          const { markdown: text } = noteOf(id);
          return text === "" || text.endsWith("\n") ? text : `${text}\n`;
        };
        const note = noteOf(id);
        reported(() => checkMarkdown(before() + markdown));
        const title = titled(note.title);
        const first = headline(markdown)[0];
        await confirmed(
          {
            title: "Add to this note?",
            details: [
              title,
              `In ${where(note.folderId)}`,
              `Adds ${lineCount(markdown)}${first === "" ? "" : `: ${cut(first)}`}`,
            ],
            confirm: "Add",
            destructive: false,
          },
          `add to the note ${JSON.stringify(title)}`,
        );
        // The user may have written in the note while asked.
        const start = before();
        reported(() => notes.updateNote(id, start + markdown));
        return read(id, start.length);
      },
    )
    .tool(
      {
        name: "move_note",
        title: "Move a note",
        description: "Moves a note into another folder.",
        inputSchema: {
          type: "object",
          properties: { id: NOTE_ID, folderId: FOLDER_ID },
          required: ["id", "folderId"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
        },
        asksUser: true,
      },
      async (args) => {
        const { id, folderId } = args as { id: string; folderId: string };
        const note = noteOf(id);
        const [from, to] = [where(note.folderId), where(folderId)];
        const title = titled(note.title);
        await confirmed(
          {
            title: "Move this note?",
            details: [title, `${from} → ${to}`],
            confirm: "Move",
            destructive: false,
          },
          `move the note ${JSON.stringify(title)}`,
        );
        return shown(reported(() => notes.moveNote(id, folderId)));
      },
    )
    .tool(
      {
        name: "delete_note",
        title: "Delete a note",
        description: "Deletes a note.",
        inputSchema: {
          type: "object",
          properties: { id: NOTE_ID },
          required: ["id"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
        },
        asksUser: true,
      },
      async (args) => {
        const { id } = args as { id: string };
        const note = noteOf(id);
        const title = titled(note.title);
        await confirmed(
          {
            title: "Delete this note?",
            details: [title, `In ${where(note.folderId)}`],
            confirm: "Delete",
            destructive: true,
          },
          `delete the note ${JSON.stringify(title)}`,
        );
        if (!notes.deleteNote(id)) {
          throw new ToolError(`there is no note ${id}`);
        }
        return { deleted: id };
      },
    )
    .tool(
      {
        name: "create_folder",
        title: "Create a folder",
        description:
          "Makes a folder, in another or at the top if parentId is left out. A name that is taken there gets a number after it.",
        inputSchema: {
          type: "object",
          properties: {
            name: { type: "string", minLength: 1, maxLength: MAX_FOLDER_NAME },
            parentId: { ...FOLDER_ID, description: "The folder it goes in." },
          },
          required: ["name"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
        asksUser: true,
      },
      async (args) => {
        const { name, parentId } = args as { name: string; parentId?: string };
        const parent = parentId === undefined ? undefined : where(parentId);
        const trimmed = reported(() => checkFolderName(name));
        await confirmed(
          {
            title: "Add this folder?",
            details: [
              trimmed,
              parent === undefined ? "At the top" : `In ${parent}`,
            ],
            confirm: "Add",
            destructive: false,
          },
          `add the folder ${JSON.stringify(trimmed)}`,
        );
        return reported(() => notes.createFolder(name, parentId ?? null));
      },
    );
}
