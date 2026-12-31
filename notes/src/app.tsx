// The notes' screen: the folders at the left, the notes of the folder in
// the middle, and the note at the right, edited as rich text by the
// display, with its commands in a toolbar and in the system menu; and
// the question asked before an AI agent changes the notes.

import {
  type App,
  Cell,
  type Capabilities,
  type Commands,
  type EditCommand,
  FieldId,
  type Font,
  HorizontalAlignment,
  Insets,
  type View,
  type ViewportSize,
  hex,
  unreachable,
} from "viewwire";
import { views } from "viewwire/jsx";
import { type MenuArea, type MenuEntry, Settings } from "wireos";
import { Questions } from "../../shared/src/confirm.ts";
import { civilAt, dateAt, sameDate } from "../../shared/src/dates.ts";
import { Presses } from "../../shared/src/presses.ts";
import {
  QuestionSheet,
  SHEET_BUTTON_GAP,
  SHEET_GAP,
  SHEET_PADDING,
  SHEET_RADIUS,
  SHEET_SCRIM,
  SHEET_TITLE_FONT,
  sheetWidth,
} from "../../shared/src/question.tsx";
import { STEP } from "../../shared/src/stepper.tsx";
import {
  type Region,
  formatDay,
  formatTime,
  regionOf,
} from "../../shared/src/region.ts";
import { Tap } from "../../shared/src/tap.ts";
import { PHONE_WIDTH, buttonPadding } from "../../shared/src/touch.ts";
import { ChecklistButton } from "./icons.tsx";
import {
  type Folder,
  type NoteSummary,
  type Notes,
  NotesError,
  headline,
} from "./notes.ts";
import { NOTES_SETTINGS, type NotesSettings, newNoteText } from "./settings.ts";

export type Msg =
  | { readonly kind: "selectFolder"; readonly id: string }
  | { readonly kind: "toggleFolder"; readonly id: string }
  | { readonly kind: "folderSheet"; readonly mode: FolderSheet["mode"] }
  | { readonly kind: "folderName"; readonly text: string }
  | { readonly kind: "inside"; readonly on: boolean }
  | { readonly kind: "saveFolder" }
  | { readonly kind: "cancel" }
  | { readonly kind: "selectNote"; readonly id: string }
  | { readonly kind: "newNote" }
  | { readonly kind: "deleteNote" }
  | { readonly kind: "edited"; readonly text: string }
  | { readonly kind: "editing"; readonly on: boolean }
  | { readonly kind: "pressed"; readonly toolbar: boolean }
  | { readonly kind: "command"; readonly command: EditCommand }
  | { readonly kind: "formatPanel" }
  | { readonly kind: "search"; readonly text: string }
  | { readonly kind: "picked"; readonly id: string }
  | { readonly kind: "back" }
  | { readonly kind: "answer"; readonly yes: boolean }
  | { readonly kind: "ignore" }
  | { readonly kind: "changed" };

/** What the sheet over the folders does. */
interface FolderSheet {
  readonly mode: "new" | "rename" | "delete";
  readonly name: string;
  /** Whether a new folder goes in the folder selected. */
  readonly inside: boolean;
  readonly error: string | undefined;
}

const {
  Button,
  Column,
  Grid,
  Label,
  Row,
  Scroll,
  Stack,
  TextField,
  Toggle,
  Widget,
} = views<Msg>();

const WHITE = hex(0xffffff);
const TEXT = hex(0x1c1c1e);
const SECONDARY = hex(0x8e8e93);
const SEPARATOR = hex(0xe5e5ea);
const SIDEBAR = hex(0xf7f7f9);
const SELECTED = hex(0xfff0b3);
const ACCENT = hex(0xd9a400);
const RED = hex(0xff3b30);
const FIELD = hex(0xeeeef2);
const TOOL = { ...STEP, text: TEXT };
const ACTION = { ...STEP, text: ACCENT };
const DANGER = { ...STEP, text: RED };
/** The Aa button while the panel of formats it opens is shown. */
const OPEN_TOOL = { ...STEP, background: SELECTED, text: TEXT };
const TOGGLE = { off: hex(0xe5e5ea), on: hex(0x34c759), knob: WHITE };

const HEADING_FONT: Font = { size: 20, weight: 700 };
const ROW_FONT: Font = { size: 15 };
const SMALL_FONT: Font = { size: 12 };

const FILL = { width: "fill", height: "fill" } as const;
const FILL_WIDTH = { width: "fill", height: "fit" } as const;
// The measures here are in logical pixels, picked near those of iOS's and
// macOS's Notes; nothing was measured for them unless a comment says so.

const FOLDERS_WIDTH = 220;
const LIST_WIDTH = 260;
/** Narrower than this, one pane is shown at a time: the two lists and an
 * editor of 240 at the least. */
export const NARROW = 720;
/** The space around each pane's contents, and between them; and the
 * line between two panes. */
const PANE_PADDING = 12;
const PANE_GAP = 8;
const PANE_SEPARATOR = 1;
/** The space between two rows of a list, and between buttons side by
 * side, and between the tools of the toolbar. */
const ROW_GAP = 2;
const BUTTON_GAP = 6;
const TOOL_GAP = 4;
/** A folder's row: how far its disclosure arrow is from the edge, and
 * how much further each level in is; the arrow's column; the row's
 * height and corners; and the space around the folder's name. */
const FOLDER_INSET = 4;
const FOLDER_INDENT = 16;
const DISCLOSURE_WIDTH = 18;
const FOLDER_ROW_HEIGHT = 30;
const ROW_RADIUS = 6;
const FOLDER_NAME_PADDING = { left: 2, top: 6, right: 8, bottom: 6 };
/** A note's row: the space around its text and its corners, and the
 * space between the date and the preview in the line under its title. */
const NOTE_PADDING = 8;
const NOTE_RADIUS = 8;
const NOTE_LINE_GAP = 8;
/** The corners of a text field. */
const FIELD_RADIUS = 8;
/** The space between the editor's edges and its text. */
const EDITOR_PADDING = 4;
/** The text of the sheet's field: 17, the body text of iOS's Human
 * Interface Guidelines. */
const SHEET_FIELD_FONT: Font = { size: 17 };
/** How tall a row of the toolbar is: as tall as a button, picked so
 * that the two rows line up whatever each holds. */
const TOOLBAR_HEIGHT = 30;
/** How tall a row of the toolbar is on a phone: 44, the least touch
 * target of Apple's Human Interface Guidelines, as `TOUCH_PADDING` of
 * shared/src/touch.ts makes a button. */
const TOUCH_TOOLBAR_HEIGHT = 44;
/** How wide the two rows of the whole toolbar are, without the back
 * button of a narrow screen: the first, of the blocks, undo, and redo,
 * 479; the second, of the styles and the lists, with Delete, 552. And
 * how wide the back button is with the space after it, 107. Measured in
 * Chromium with Noto Sans, which the system ships, and rounded up; a
 * display whose font is wider shows the phone's toolbar a little
 * sooner. */
const TOOLBAR_FIRST_ROW = 480;
const TOOLBAR_SECOND_ROW = 555;
const BACK_BUTTON = 110;

/** The editing commands, as the toolbar shows them; the system menu
 * shows undo and redo. */
const FORMAT: readonly [EditCommand, string, string][] = [
  ["title", "Title", "Title"],
  ["heading", "Heading", "Heading"],
  ["subheading", "Subheading", "Sub"],
  ["body", "Body", "Body"],
  ["monospaced", "Monospaced", "Mono"],
];
const STYLE: readonly [EditCommand, string, string][] = [
  ["bold", "Bold", "B"],
  ["italic", "Italic", "I"],
  ["underline", "Underline", "U"],
  ["strikethrough", "Strikethrough", "S"],
];
const LISTS: readonly [EditCommand, string, string][] = [
  ["bulletedList", "Bulleted List", "•"],
  ["dashedList", "Dashed List", "–"],
  ["numberedList", "Numbered List", "1."],
  // Drawn as an icon: see `icons.tsx`.
  ["checklist", "Checklist", ""],
  ["outdent", "Outdent", "⇤"],
  ["indent", "Indent", "⇥"],
];
const EDIT: readonly [EditCommand, string, string][] = [
  ["undo", "Undo", "↶"],
  ["redo", "Redo", "↷"],
];
const COMMANDS = [...FORMAT, ...STYLE, ...LISTS, ...EDIT];
/** The blocks in the panel of formats, each in a font like the one it
 * gives, as Apple Notes shows them, and how many go in its first row:
 * on the narrowest phone, 320 wide, five do not fit side by side. */
const BLOCK_FONTS: Readonly<Partial<Record<EditCommand, Font>>> = {
  title: { size: 18, weight: 700 },
  heading: { weight: 700 },
  subheading: { weight: 600 },
  monospaced: { family: "monospace" },
};
const FIRST_BLOCKS = 3;
/** The lists in the panel of formats: the checklist has a button of its
 * own beside Aa, as in Apple Notes. */
const PANEL_LISTS = LISTS.filter(([command]) => command !== "checklist");

const items = (commands: readonly [EditCommand, string, string][]) =>
  commands.map(([id, label]) => ({ id, label }));

/** The system menu the app sets. The text's format, style, and lists
 * are left to the toolbar: one system menu holds what a Mac spreads over
 * several menus in its menu bar, and with them it was too long to use. */
export const SYSTEM_MENU: readonly MenuEntry[] = [
  {
    label: "Note",
    items: [
      { id: "note.new", label: "New Note" },
      { id: "note.delete", label: "Delete Note" },
      { id: "folder.new", label: "New Folder" },
    ],
  },
  { label: "Edit", items: items(EDIT) },
];

export interface NotesAppOptions {
  readonly now?: () => number;
  /** The system menu, if the app has one. */
  readonly menu?: MenuArea;
  /** The user's settings of the notes; the defaults without. */
  readonly settings?: Settings<NotesSettings>;
  /** The questions the notes' tools ask before a change, which the
   * screen shows. */
  readonly questions?: Questions;
}

/** The notes' screen over `notes`. */
export class NotesApp implements App<Msg> {
  private readonly now: () => number;
  private readonly menu: MenuArea | undefined;
  readonly settings: Settings<NotesSettings>;
  readonly questions: Questions;
  private region: Region = regionOf();
  /** The width of the viewport; until the display says it, that of a
   * small tablet held sideways, picked so that the first frame has the
   * panes side by side. */
  private width = 800;
  private folderId: string;
  private noteId: string | undefined;
  private collapsed = new Set<string>();
  private query = "";
  private sheet: FolderSheet | undefined;
  /** Whether the panel of formats of a narrow editor is shown. */
  private formatPanel = false;
  /** Which pane a narrow screen shows. */
  private pane: "folders" | "notes" | "editor" = "notes";
  /** Whether the editor has the keyboard focus. */
  private editing = false;
  /** Whether the commands give the editor the focus back: a press on
   * the toolbar took it from the editor while the note was edited. A
   * tool pressed while it was not edited formats the note without the
   * focus, so that no on-screen keyboard comes up for it. */
  private focusBack = false;
  /** `focusBack` as it was before the press being handled, which the
   * box around the whole screen hears first and resets it for. */
  private focusBackBefore = false;
  readonly editor = FieldId.create();
  readonly folderField = FieldId.create();

  constructor(
    readonly notes: Notes,
    options: NotesAppOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.menu = options.menu;
    this.settings = options.settings ?? Settings.local(NOTES_SETTINGS);
    this.questions = options.questions ?? new Questions();
    this.folderId = notes.folders()[0]?.id ?? "";
    this.noteId = notes.listNotes(this.folderId)[0]?.id;
  }

  /** The font of a note's body text, of the size the user set. */
  bodyFont(): Font {
    return { size: this.settings.get("fontSize") };
  }

  connect(send: (message: Msg) => void): void {
    this.notes.onChange(() => send({ kind: "changed" }));
    // The body text follows its size as the user moves it.
    this.settings.onChange(() => send({ kind: "changed" }));
    this.questions.onChange(() => send({ kind: "changed" }));
    if (this.menu !== undefined) {
      this.menu.onPicked((id) => send({ kind: "picked", id }));
      this.menu.set(SYSTEM_MENU).catch((error: unknown) => {
        console.error(`notes: the system menu: ${String(error)}`);
      });
    }
  }

  capabilitiesChanged(capabilities: Capabilities): void {
    this.region = regionOf(capabilities.region);
  }

  viewportChanged(viewport: ViewportSize): void {
    this.width = viewport[0];
  }

  update(message: Msg, commands: Commands<Msg>): void {
    switch (message.kind) {
      case "selectFolder":
        this.leaveNote();
        this.folderId = message.id;
        this.query = "";
        this.noteId = this.notes.listNotes(message.id)[0]?.id;
        this.pane = "notes";
        break;
      case "toggleFolder":
        if (!this.collapsed.delete(message.id)) {
          this.collapsed.add(message.id);
        }
        break;
      case "folderSheet":
        this.openSheet(message.mode, commands);
        break;
      case "folderName":
        if (this.sheet !== undefined) {
          this.sheet = { ...this.sheet, name: message.text, error: undefined };
        }
        break;
      case "inside":
        if (this.sheet !== undefined) {
          this.sheet = { ...this.sheet, inside: message.on };
        }
        break;
      case "saveFolder":
        this.saveFolder();
        break;
      case "cancel":
        this.sheet = undefined;
        break;
      case "selectNote":
        if (message.id !== this.noteId) {
          this.leaveNote();
        }
        this.noteId = message.id;
        this.pane = "editor";
        break;
      case "newNote":
        this.newNote(commands);
        break;
      case "deleteNote":
        if (this.noteId !== undefined) {
          this.notes.deleteNote(this.noteId);
          this.noteId = this.notes.listNotes(this.folderId)[0]?.id;
        }
        break;
      case "edited":
        if (
          this.noteId !== undefined &&
          this.notes.getNote(this.noteId) !== undefined
        ) {
          this.notes.updateNote(this.noteId, message.text);
        }
        break;
      case "editing":
        this.editing = message.on;
        if (message.on) {
          this.focusBack = false;
        }
        break;
      case "pressed":
        // The display takes the focus from the editor after the press is
        // reported, so a press that ends editing finds it still on; and a
        // second tool pressed before the focus is back keeps it coming.
        if (message.toolbar) {
          this.focusBack = this.editing || this.focusBackBefore;
        } else {
          this.focusBackBefore = this.focusBack;
          this.focusBack = false;
        }
        break;
      case "command":
        if (this.noteId !== undefined) {
          if (this.focusBack) {
            commands.focusField(this.editor);
          }
          commands.editField(this.editor, message.command);
        }
        break;
      case "formatPanel":
        // Opening the panel puts the keyboard away, as Apple Notes'
        // panel takes the on-screen keyboard's place: its tools format
        // the note without giving the editor the focus back.
        this.formatPanel = !this.formatPanel;
        this.focusBack = false;
        break;
      case "search":
        this.query = message.text;
        break;
      case "picked":
        this.picked(message.id, commands);
        break;
      case "back":
        this.pane = this.pane === "editor" ? "notes" : "folders";
        break;
      case "answer":
        this.questions.answer(message.yes);
        break;
      case "ignore":
        break;
      case "changed":
        // What an agent deleted is not shown.
        if (
          this.notes.folders().every((folder) => folder.id !== this.folderId)
        ) {
          this.folderId = this.notes.folders()[0]?.id ?? "";
        }
        if (
          this.noteId !== undefined &&
          this.notes.getNote(this.noteId) === undefined
        ) {
          this.noteId = undefined;
        }
        break;
      default:
        unreachable(message);
    }
  }

  private picked(id: string, commands: Commands<Msg>): void {
    if (id === "note.new") {
      this.newNote(commands);
    } else if (id === "note.delete") {
      this.update({ kind: "deleteNote" }, commands);
    } else if (id === "folder.new") {
      this.openSheet("new", commands);
    } else {
      const command = COMMANDS.find(([name]) => name === id)?.[0];
      if (command !== undefined) {
        this.update({ kind: "command", command }, commands);
      }
    }
  }

  /** Deletes the note being left if nothing was written in it, as a note
   * that was made and left empty. */
  private leaveNote(): void {
    const note =
      this.noteId === undefined ? undefined : this.notes.getNote(this.noteId);
    if (note !== undefined && headline(note.markdown)[0] === "") {
      this.notes.deleteNote(note.id);
    }
  }

  private newNote(commands: Commands<Msg>): void {
    this.leaveNote();
    this.query = "";
    const text = newNoteText(this.settings.get("newNoteStartsWith"));
    this.noteId = this.notes.createNote(this.folderId, text).id;
    this.pane = "editor";
    commands.focusField(this.editor);
    // The display reports the focus too, but the toolbar need not wait.
    this.editing = true;
  }

  private openSheet(mode: FolderSheet["mode"], commands: Commands<Msg>): void {
    const folder = this.notes.folders().find((one) => one.id === this.folderId);
    const name = mode === "new" ? "" : (folder?.name ?? "");
    this.sheet = { mode, name, inside: false, error: undefined };
    if (mode !== "delete") {
      commands.focusField(this.folderField);
    }
  }

  private saveFolder(): void {
    const sheet = this.sheet;
    if (sheet === undefined) {
      return;
    }
    try {
      if (sheet.mode === "new") {
        const inside =
          sheet.inside &&
          this.notes.folders().some((one) => one.id === this.folderId);
        const parent = inside ? this.folderId : null;
        this.leaveNote();
        this.folderId = this.notes.createFolder(sheet.name, parent).id;
        this.collapsed.delete(parent ?? "");
        this.noteId = undefined;
      } else if (sheet.mode === "rename") {
        this.notes.renameFolder(this.folderId, sheet.name);
      } else {
        this.notes.deleteFolder(this.folderId);
        this.folderId = this.notes.folders()[0]?.id ?? "";
        this.noteId = this.notes.listNotes(this.folderId)[0]?.id;
      }
      this.sheet = undefined;
    } catch (error) {
      if (!(error instanceof NotesError)) {
        throw error;
      }
      this.sheet = { ...sheet, error: error.message };
    }
  }

  view(): View<Msg> {
    const narrow = this.width < NARROW;
    const panes = narrow
      ? [
          this.pane === "folders"
            ? this.foldersPane(true)
            : this.pane === "notes"
              ? this.listPane(true)
              : this.editorPane(true),
        ]
      : [this.foldersPane(false), this.listPane(false), this.editorPane(false)];
    // The press box hears a press before the toolbar's box does.
    return (
      <Widget
        widget={new Presses<Msg>({ kind: "pressed", toolbar: false })}
        sizing={FILL}
      >
        <Stack sizing={FILL} style={{ backgroundColor: WHITE }}>
          <Row
            sizing={FILL}
            gap={PANE_SEPARATOR}
            style={{ backgroundColor: SEPARATOR }}
          >
            {panes}
          </Row>
          {this.sheet !== undefined && this.folderSheet(this.sheet)}
          {this.questions.current !== undefined && (
            <QuestionSheet
              question={this.questions.current}
              width={sheetWidth(this.width)}
              onAnswer={(yes): Msg => ({ kind: "answer", yes })}
              ignore={{ kind: "ignore" }}
            />
          )}
        </Stack>
      </Widget>
    );
  }

  private foldersPane(narrow: boolean): View<Msg> {
    const folders = this.notes.folders();
    const depth = new Map<string, number>();
    const hidden = new Set<string>();
    const rows: View<Msg>[] = [];
    for (const folder of folders) {
      const parent = folder.parentId;
      const level = parent === null ? 0 : (depth.get(parent) ?? 0) + 1;
      depth.set(folder.id, level);
      if (
        parent !== null &&
        (hidden.has(parent) || this.collapsed.has(parent))
      ) {
        hidden.add(folder.id);
        continue;
      }
      const children = folders.some((one) => one.parentId === folder.id);
      rows.push(this.folderRow(folder, level, children));
    }
    const selected = folders.some((one) => one.id === this.folderId);
    return (
      <Column
        sizing={{ width: narrow ? "fill" : FOLDERS_WIDTH, height: "fill" }}
        gap={PANE_GAP}
        padding={Insets.all(PANE_PADDING)}
        style={{ backgroundColor: SIDEBAR }}
      >
        <Label font={HEADING_FONT} color={TEXT}>
          Folders
        </Label>
        <Scroll sizing={FILL}>
          <Column sizing={FILL_WIDTH} gap={ROW_GAP}>
            {rows}
          </Column>
        </Scroll>
        <Button colors={ACTION} onTap={{ kind: "folderSheet", mode: "new" }}>
          New Folder
        </Button>
        {selected && (
          <Row gap={BUTTON_GAP} sizing={FILL_WIDTH}>
            <Button
              colors={TOOL}
              onTap={{ kind: "folderSheet", mode: "rename" }}
            >
              Rename
            </Button>
            <Button
              colors={DANGER}
              onTap={{ kind: "folderSheet", mode: "delete" }}
            >
              Delete
            </Button>
          </Row>
        )}
      </Column>
    );
  }

  private folderRow(
    folder: Folder,
    level: number,
    children: boolean,
  ): View<Msg> {
    const selected = folder.id === this.folderId;
    const arrow = this.collapsed.has(folder.id) ? "▸" : "▾";
    return (
      <Row
        sizing={FILL_WIDTH}
        vertical="center"
        padding={{
          left: FOLDER_INSET + level * FOLDER_INDENT,
          top: 0,
          right: 0,
          bottom: 0,
        }}
        style={{
          backgroundColor: selected ? SELECTED : SIDEBAR,
          cornerRadius: ROW_RADIUS,
        }}
      >
        <Widget
          widget={
            new Tap<Msg>(
              { kind: "toggleFolder", id: folder.id },
              { horizontal: "center", vertical: "center" },
            )
          }
          sizing={{ width: DISCLOSURE_WIDTH, height: FOLDER_ROW_HEIGHT }}
        >
          <Label font={SMALL_FONT} color={SECONDARY}>
            {children ? arrow : ""}
          </Label>
        </Widget>
        <Widget
          widget={
            new Tap<Msg>(
              { kind: "selectFolder", id: folder.id },
              { padding: FOLDER_NAME_PADDING },
            )
          }
          sizing={FILL_WIDTH}
        >
          <Row sizing={FILL_WIDTH} gap={BUTTON_GAP}>
            <Label font={ROW_FONT} color={TEXT} sizing={FILL_WIDTH}>
              {folder.name}
            </Label>
            <Label font={ROW_FONT} color={SECONDARY}>
              {String(folder.noteCount)}
            </Label>
          </Row>
        </Widget>
      </Row>
    );
  }

  private listPane(narrow: boolean): View<Msg> {
    const folder = this.notes.folders().find((one) => one.id === this.folderId);
    const list =
      this.query.trim() === ""
        ? this.notes.listNotes(this.folderId)
        : this.notes.search(this.query);
    return (
      <Column
        sizing={{ width: narrow ? "fill" : LIST_WIDTH, height: "fill" }}
        gap={PANE_GAP}
        padding={Insets.all(PANE_PADDING)}
        style={{ backgroundColor: WHITE }}
      >
        <Row gap={BUTTON_GAP} vertical="center" sizing={FILL_WIDTH}>
          {narrow && (
            <Button colors={ACTION} onTap={{ kind: "back" }}>
              ‹ Folders
            </Button>
          )}
          <Label font={HEADING_FONT} color={TEXT} sizing={FILL_WIDTH}>
            {folder?.name ?? ""}
          </Label>
          <Button colors={ACTION} onTap={{ kind: "newNote" }}>
            New Note
          </Button>
        </Row>
        <TextField
          text={this.query}
          purpose="search"
          placeholder="Search"
          font={ROW_FONT}
          color={TEXT}
          onChange={(text) => ({ kind: "search", text })}
          sizing={FILL_WIDTH}
          style={{ backgroundColor: FIELD, cornerRadius: FIELD_RADIUS }}
        />
        {list.length === 0 ? (
          <Label font={ROW_FONT} color={SECONDARY}>
            No Notes
          </Label>
        ) : (
          <Scroll sizing={FILL}>
            <Column sizing={FILL_WIDTH} gap={ROW_GAP}>
              {list.map((note) => this.noteRow(note))}
            </Column>
          </Scroll>
        )}
      </Column>
    );
  }

  private noteRow(note: NoteSummary): View<Msg> {
    const selected = note.id === this.noteId;
    const updated = civilAt(note.updated, this.region.timeZone);
    const today = dateAt(this.now(), this.region.timeZone);
    const when = sameDate(updated.date, today)
      ? formatTime(updated.time, this.region)
      : formatDay(updated.date, this.region, {
          year: "2-digit",
          month: "numeric",
          day: "numeric",
        });
    return (
      <Widget
        widget={
          new Tap<Msg>(
            { kind: "selectNote", id: note.id },
            { padding: Insets.all(NOTE_PADDING) },
          )
        }
        sizing={FILL_WIDTH}
        style={{
          backgroundColor: selected ? SELECTED : WHITE,
          cornerRadius: NOTE_RADIUS,
          clipsChildren: true,
        }}
      >
        <Column gap={ROW_GAP} sizing={FILL_WIDTH} horizontal="start">
          <Label font={{ ...ROW_FONT, weight: 600 }} color={TEXT}>
            {note.title === "" ? "New Note" : note.title}
          </Label>
          <Row gap={NOTE_LINE_GAP}>
            <Label font={SMALL_FONT} color={TEXT}>
              {when}
            </Label>
            <Label font={SMALL_FONT} color={SECONDARY}>
              {note.preview === "" ? "No additional text" : note.preview}
            </Label>
          </Row>
        </Column>
      </Widget>
    );
  }

  /** Whether the whole toolbar fits the editor of a screen this wide,
   * or the editor shows the toolbar of a phone. */
  private wholeToolbar(narrow: boolean): boolean {
    const pane = narrow
      ? this.width
      : this.width - FOLDERS_WIDTH - LIST_WIDTH - 2 * PANE_SEPARATOR;
    const back = narrow ? BACK_BUTTON : 0;
    const needed = Math.max(back + TOOLBAR_FIRST_ROW, TOOLBAR_SECOND_ROW);
    return pane - 2 * PANE_PADDING >= needed;
  }

  private editorPane(narrow: boolean): View<Msg> {
    const note =
      this.noteId === undefined ? undefined : this.notes.getNote(this.noteId);
    const toolbar = this.wholeToolbar(narrow)
      ? this.wholeToolbarRows(narrow, note !== undefined)
      : this.phoneToolbar(narrow, note !== undefined);
    // The editor is in a stack, so that on a narrow screen, where its
    // pane takes the place of the list's, it never takes over the
    // widget of the list's search field, which keeps that field's
    // background; and the toolbar is one column, so that the editor
    // stays where it is in its pane as the toolbar changes.
    return (
      <Column
        sizing={FILL}
        gap={PANE_GAP}
        padding={Insets.all(PANE_PADDING)}
        style={{ backgroundColor: WHITE }}
      >
        <Column sizing={FILL_WIDTH} gap={PANE_GAP}>
          {toolbar}
        </Column>
        {note === undefined ? (
          <Label font={ROW_FONT} color={SECONDARY}>
            No Note
          </Label>
        ) : (
          <Stack sizing={FILL}>
            <TextField
              id={this.editor}
              kind="rich"
              text={note.markdown}
              font={this.bodyFont()}
              color={TEXT}
              accent={ACCENT}
              padding={{ x: EDITOR_PADDING, y: EDITOR_PADDING }}
              onChange={(text) => ({ kind: "edited", text })}
              onFocus={(on) => ({ kind: "editing", on })}
              sizing={FILL}
            />
          </Stack>
        )}
      </Column>
    );
  }

  /** A button of the toolbar that gives `command`: of the row's
   * `height`, with `padding` and `font`, or the button's own if left out,
   * and filling `cell` of a grid if it is given. */
  private tool(
    [command, label, short]: readonly [EditCommand, string, string],
    options: {
      readonly padding?: Insets;
      readonly height: number | "fill";
      readonly font?: Font;
      readonly cell?: Cell;
    },
  ): View<Msg> {
    const onTap: Msg = { kind: "command", command };
    if (command === "checklist") {
      return (
        <ChecklistButton colors={TOOL} onTap={onTap} height={options.height} />
      );
    }
    const font =
      options.font ??
      (command === "bold"
        ? { weight: 700 }
        : command === "italic"
          ? { italic: true }
          : {});
    return (
      <Button
        colors={TOOL}
        font={font}
        padding={options.padding}
        onTap={onTap}
        sizing={
          options.cell === undefined
            ? undefined
            : { width: "fill", height: "fill" }
        }
        cell={options.cell}
      >
        {short === "" ? label : short}
      </Button>
    );
  }

  /** The whole toolbar, in two rows: the blocks, undo, and redo; and the
   * styles, the lists, and Delete. It shows whenever a note is, edited
   * or not: formatting needs no keyboard, on-screen or not. */
  private wholeToolbarRows(narrow: boolean, shown: boolean): View<Msg>[] {
    const row = { width: "fill", height: TOOLBAR_HEIGHT } as const;
    const tool = (entry: readonly [EditCommand, string, string]) =>
      this.tool(entry, { height: "fill" });
    return [
      <Row gap={BUTTON_GAP} vertical="center" sizing={row}>
        {narrow && (
          <Button colors={ACTION} onTap={{ kind: "back" }}>
            ‹ Notes
          </Button>
        )}
        <Widget
          widget={new Presses<Msg>({ kind: "pressed", toolbar: true })}
          sizing={FILL}
        >
          <Row gap={TOOL_GAP} vertical="center" sizing={FILL}>
            {shown && [...FORMAT, ...EDIT].map(tool)}
          </Row>
        </Widget>
      </Row>,
      <Row gap={TOOL_GAP} vertical="center" sizing={row}>
        <Widget
          widget={new Presses<Msg>({ kind: "pressed", toolbar: true })}
          sizing={FILL}
        >
          <Row gap={TOOL_GAP} vertical="center" sizing={FILL}>
            {shown && [...STYLE, ...LISTS].map(tool)}
          </Row>
        </Widget>
        {shown && (
          <Button colors={DANGER} onTap={{ kind: "deleteNote" }}>
            Delete
          </Button>
        )}
      </Row>,
    ];
  }

  /**
   * The toolbar of an editor too narrow for the whole one, as on a
   * phone, after Apple Notes' on an iPhone: one row of the back button,
   * Aa, the checklist, and Delete, and under it, while Aa is on, the
   * panel of formats: the blocks, the styles, and the lists with indent
   * and outdent, each row of buttons of equal width. Undo and redo are
   * in the system menu. On a phone every button is a touch target.
   */
  private phoneToolbar(narrow: boolean, shown: boolean): View<Msg>[] {
    const padding = buttonPadding(this.width);
    const height =
      this.width < PHONE_WIDTH ? TOUCH_TOOLBAR_HEIGHT : TOOLBAR_HEIGHT;
    const row = { width: "fill", height } as const;
    const top = (
      <Row gap={BUTTON_GAP} vertical="center" sizing={row}>
        {narrow && (
          <Button colors={ACTION} padding={padding} onTap={{ kind: "back" }}>
            ‹ Notes
          </Button>
        )}
        <Widget
          widget={new Presses<Msg>({ kind: "pressed", toolbar: true })}
          sizing={FILL}
        >
          <Row gap={BUTTON_GAP} vertical="center" sizing={FILL}>
            {shown && [
              <Button
                colors={this.formatPanel ? OPEN_TOOL : TOOL}
                padding={padding}
                onTap={{ kind: "formatPanel" }}
              >
                Aa
              </Button>,
              this.tool(["checklist", "Checklist", ""], { height: "fill" }),
            ]}
          </Row>
        </Widget>
        {shown && (
          <Button
            colors={DANGER}
            padding={padding}
            onTap={{ kind: "deleteNote" }}
          >
            Delete
          </Button>
        )}
      </Row>
    );
    if (!(shown && this.formatPanel)) {
      return [top];
    }
    // The blocks by their whole names, which fit three or two to a row;
    // the styles and the lists as in the whole toolbar.
    const grid = (
      entries: readonly (readonly [EditCommand, string, string])[],
      named = false,
    ) => (
      <Grid rows={1} columns={entries.length} gap={TOOL_GAP} sizing={row}>
        {entries.map(([command, label, short], column) =>
          this.tool([command, label, named ? label : short], {
            height: "fill",
            padding: Insets.ZERO,
            font: BLOCK_FONTS[command],
            cell: Cell.at(0, column),
          }),
        )}
      </Grid>
    );
    return [
      top,
      <Widget
        widget={new Presses<Msg>({ kind: "pressed", toolbar: true })}
        sizing={FILL_WIDTH}
      >
        <Column gap={TOOL_GAP} sizing={FILL_WIDTH}>
          {grid(FORMAT.slice(0, FIRST_BLOCKS), true)}
          {grid(FORMAT.slice(FIRST_BLOCKS), true)}
          {grid(STYLE)}
          {grid(PANEL_LISTS)}
        </Column>
      </Widget>,
    ];
  }

  private folderSheet(sheet: FolderSheet): View<Msg> {
    const width = sheetWidth(this.width);
    const folder = this.notes.folders().find((one) => one.id === this.folderId);
    const title =
      sheet.mode === "new"
        ? "New Folder"
        : sheet.mode === "rename"
          ? "Rename Folder"
          : "Delete Folder";
    return (
      <Widget
        widget={
          new Tap<Msg>(
            { kind: "cancel" },
            { horizontal: "center", vertical: "center" },
          )
        }
        sizing={FILL}
        style={{ backgroundColor: SHEET_SCRIM }}
      >
        <Widget
          widget={
            new Tap<Msg>(
              { kind: "ignore" },
              { padding: Insets.all(SHEET_PADDING) },
            )
          }
          sizing={{ width, height: "fit" }}
          style={{ backgroundColor: WHITE, cornerRadius: SHEET_RADIUS }}
        >
          <Column gap={SHEET_GAP} sizing={FILL_WIDTH}>
            <Label
              font={SHEET_TITLE_FONT}
              color={TEXT}
              alignment={HorizontalAlignment.CENTER}
              sizing={FILL_WIDTH}
            >
              {title}
            </Label>
            {sheet.mode === "delete" ? (
              <Label font={ROW_FONT} color={TEXT}>
                {`“${folder?.name ?? ""}” and the notes and folders in it will be deleted.`}
              </Label>
            ) : (
              <TextField
                id={this.folderField}
                text={sheet.name}
                placeholder="Name"
                font={SHEET_FIELD_FONT}
                color={TEXT}
                onChange={(text) => ({ kind: "folderName", text })}
                onSubmit={() => ({ kind: "saveFolder" })}
                sizing={FILL_WIDTH}
                style={{ backgroundColor: FIELD, cornerRadius: FIELD_RADIUS }}
              />
            )}
            {sheet.mode === "new" && folder !== undefined && (
              <Widget
                widget={new Tap<Msg>({ kind: "inside", on: !sheet.inside })}
                sizing={FILL_WIDTH}
              >
                <Row
                  gap={SHEET_BUTTON_GAP}
                  vertical="center"
                  sizing={FILL_WIDTH}
                >
                  <Label font={ROW_FONT} color={TEXT} sizing={FILL_WIDTH}>
                    {`Inside “${folder.name}”`}
                  </Label>
                  <Toggle
                    on={sheet.inside}
                    colors={TOGGLE}
                    onChange={(on) => ({ kind: "inside", on })}
                  />
                </Row>
              </Widget>
            )}
            {sheet.error !== undefined && (
              <Label font={SMALL_FONT} color={RED}>
                {sheet.error}
              </Label>
            )}
            <Row gap={SHEET_BUTTON_GAP} horizontal="end" sizing={FILL_WIDTH}>
              <Button colors={TOOL} onTap={{ kind: "cancel" }}>
                Cancel
              </Button>
              <Button
                colors={sheet.mode === "delete" ? DANGER : ACTION}
                onTap={{ kind: "saveFolder" }}
              >
                {sheet.mode === "delete" ? "Delete" : "Save"}
              </Button>
            </Row>
          </Column>
        </Widget>
      </Widget>
    );
  }
}
