// The reminders' screen: one list, a field to add to it, a sheet to
// change one, an alert when one with an alarm is due, and the question
// asked before an AI agent changes the reminders.

import {
  type App,
  type Capabilities,
  type Commands,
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
import { Settings } from "wireos";
import { Questions } from "../../shared/src/confirm.ts";
import {
  type CivilDate,
  type CivilTime,
  addDays,
  civilAt,
  daysBetween,
  formatDate,
  MINUTES_PER_DAY,
  instantOf,
  parseDate,
} from "../../shared/src/dates.ts";
import {
  type Region,
  formatDay,
  formatTime,
  regionOf,
} from "../../shared/src/region.ts";
import {
  QuestionSheet,
  SHEET_BUTTON_GAP,
  SHEET_GAP,
  SHEET_PADDING,
  SHEET_RADIUS,
  SHEET_SCRIM,
  SHEET_FIELD_FONT,
  SHEET_SMALL_FONT,
  SHEET_TITLE_FONT,
  sheetWidth,
} from "../../shared/src/question.tsx";
import { STEP, Stepper } from "../../shared/src/stepper.tsx";
import { Tap } from "../../shared/src/tap.ts";
import { dueText } from "./due.ts";
import {
  type Due,
  type Reminder,
  ReminderError,
  type Reminders,
} from "./reminders.ts";
import { REMINDERS_SETTINGS, type RemindersSettings } from "./settings.ts";

export type Msg =
  | { readonly kind: "newTitle"; readonly text: string }
  | { readonly kind: "add" }
  | { readonly kind: "toggle"; readonly id: string }
  | { readonly kind: "showCompleted"; readonly on: boolean }
  | { readonly kind: "edit"; readonly id: string }
  | { readonly kind: "title"; readonly text: string }
  | { readonly kind: "notes"; readonly text: string }
  | { readonly kind: "hasDate"; readonly on: boolean }
  | { readonly kind: "hasTime"; readonly on: boolean }
  | { readonly kind: "alarm"; readonly on: boolean }
  | { readonly kind: "shift"; readonly minutes: number }
  | { readonly kind: "save" }
  | { readonly kind: "cancel" }
  | { readonly kind: "delete" }
  | { readonly kind: "dismiss"; readonly id: string }
  | { readonly kind: "answer"; readonly yes: boolean }
  | { readonly kind: "ignore" }
  | { readonly kind: "changed" };

const { Button, Column, Label, Row, Scroll, Stack, TextField, Toggle, Widget } =
  views<Msg>();

const WHITE = hex(0xffffff);
const TEXT = hex(0x1c1c1e);
const SECONDARY = hex(0x8e8e93);
const SEPARATOR = hex(0xe5e5ea);
const ORANGE = hex(0xff9500);
const RED = hex(0xff3b30);
const FIELD = hex(0xf2f2f7);
const DANGER = { ...STEP, text: RED };
const TOGGLE = { off: hex(0xe5e5ea), on: hex(0x34c759), knob: WHITE };

/** The sizes of the text styles of iOS's Human Interface Guidelines: the
 * title, Title 1's 28, bold; a reminder, Callout's 16; and smaller
 * text, such as when a reminder is due, Caption 1's 12. */
const TITLE_FONT: Font = { size: 28, weight: 700 };
const ROW_FONT: Font = { size: 16 };
const SMALL_FONT: Font = { size: 12 };

// The measures here are in logical pixels, picked near those of iOS's
// Reminders; nothing was measured for them unless a comment says so.

/** The space around the screen's contents, and between them. */
const PADDING = 16;
const GAP = 10;
/** The space between the title and the button beside it, and between a
 * switch's words and the switch. */
const TITLE_GAP = 8;
/** The corners of a text field. */
const FIELD_RADIUS = 8;
/** The hairline between two reminders. */
const SEPARATOR_HEIGHT = 1;
/** An alert: the space around its text, its corners, and the space
 * between its two lines. */
const ALERT_PADDING = 12;
const ALERT_RADIUS = 10;
const LINE_GAP = 2;
/** An alert's title: a reminder's text, in the title of the shared
 * sheets, so that every title over a panel is alike. */
const ALERT_TITLE_FONT: Font = SHEET_TITLE_FONT;
/** A reminder's row: the space around it, and between the circle and
 * the text. */
const ROW_PADDING = 10;
const ROW_GAP = 12;
/** The circle that completes a reminder, as iOS's Reminders draws it: a
 * ring two pixels thick, around a white disc, or filled with a check. */
const CIRCLE = 24;
const CIRCLE_RING = 2;
/** The check in a completed reminder's circle: picked to fill most of
 * `CIRCLE`. */
const CHECK_FONT: Font = { size: 14, weight: 700 };
/** The sheet is wider than a question, for the steppers of the day and
 * the time side by side with their words. */
const SHEET_WIDTH = 400;
/** How many lines the notes' field shows. */
const NOTES_LINES = 3;
/** The width of the day's value in its stepper, "Wed, Dec 31, 2026", and
 * of the time's, "12:45 PM". */
const DAY_WIDTH = 150;
const TIME_WIDTH = 90;
/** How far the time's stepper moves: a quarter of an hour, as the
 * Calendar's selection does. */
const TIME_STEP = 15;
/** The hour a day starts at when it is turned on, and that a reminder
 * with only a day gets for its time: nine in the morning, as iOS's
 * Reminders gives. */
const DEFAULT_HOUR = 9;
/** The most alerts shown at once; older ones go first. Picked so that
 * alerts do not push the list off the screen. */
const MAX_ALERTS = 3;

const FILL = { width: "fill", height: "fill" } as const;
const FILL_WIDTH = { width: "fill", height: "fit" } as const;
const EPOCH: CivilDate = { year: 1970, month: 1, day: 1 };
/** How long an alert stays, in milliseconds, and how often alarms are
 * looked for: picked, long enough to be read, and often enough that an
 * alarm is not seen late. */
export const ALERT_MS = 10_000;
const TICK_MS = 1_000;

/** A reminder as the sheet changes it. */
interface Draft {
  readonly id: string;
  readonly title: string;
  readonly notes: string;
  readonly hasDate: boolean;
  readonly hasTime: boolean;
  /** The day and time, in minutes since 1970-01-01 on the user's
   * clock. */
  readonly minutes: number;
  readonly alarm: boolean;
  readonly error: string | undefined;
}

interface Alert {
  readonly id: string;
  readonly title: string;
  readonly until: number;
}

function minutesOf(date: CivilDate, time: CivilTime): number {
  return (
    daysBetween(EPOCH, date) * MINUTES_PER_DAY + time.hour * 60 + time.minute
  );
}

function civilOf(minutes: number): { date: CivilDate; time: CivilTime } {
  const days = Math.floor(minutes / MINUTES_PER_DAY);
  const left = minutes - days * MINUTES_PER_DAY;
  return {
    date: addDays(EPOCH, days),
    time: { hour: Math.floor(left / 60), minute: left % 60 },
  };
}

export interface RemindersAppOptions {
  readonly now?: () => number;
  /** The user's settings of the reminders; the defaults without. */
  readonly settings?: Settings<RemindersSettings>;
  /** The questions the reminders' tools ask before a change, which the
   * screen shows. */
  readonly questions?: Questions;
}

/** The reminders' screen over `reminders`. */
export class RemindersApp implements App<Msg> {
  private readonly now: () => number;
  private region: Region = regionOf();
  private newTitle = "";
  readonly settings: Settings<RemindersSettings>;
  readonly questions: Questions;
  private draft: Draft | undefined;
  private alerts: Alert[] = [];
  /** Until when alarms have been looked for. */
  private checked: number;
  /** The width of the viewport; until the display says it, that of a
   * small tablet held sideways, picked. */
  private width = 800;
  readonly newField = FieldId.create();

  constructor(
    readonly reminders: Reminders,
    options: RemindersAppOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.settings = options.settings ?? Settings.local(REMINDERS_SETTINGS);
    this.questions = options.questions ?? new Questions();
    this.checked = this.now();
  }

  connect(send: (message: Msg) => void): void {
    this.reminders.onChange(() => send({ kind: "changed" }));
    this.settings.onChange(() => send({ kind: "changed" }));
    this.questions.onChange(() => send({ kind: "changed" }));
  }

  /** Where the user is, as the screen shows days and times. */
  get userRegion(): Region {
    return this.region;
  }

  /** Whether completed reminders are listed: a setting of the user's,
   * which the button sets as the Settings app does. */
  private get showCompleted(): boolean {
    return this.settings.get("showCompleted");
  }

  capabilitiesChanged(capabilities: Capabilities): void {
    this.region = regionOf(capabilities.region);
  }

  viewportChanged(viewport: ViewportSize): void {
    this.width = viewport[0];
  }

  tickInterval(): number {
    return TICK_MS;
  }

  /** Shows an alert for each alarm that went off since the last tick,
   * and takes away those shown long enough. */
  tick(): void {
    const now = this.now();
    const due =
      now > this.checked ? this.reminders.alarms(this.checked, now) : [];
    this.checked = Math.max(this.checked, now);
    this.alerts = [
      ...this.alerts.filter((alert) => alert.until > now),
      ...due.map(({ id, title }) => ({ id, title, until: now + ALERT_MS })),
    ].slice(-MAX_ALERTS);
  }

  update(message: Msg, commands: Commands<Msg>): void {
    switch (message.kind) {
      case "newTitle":
        this.newTitle = message.text;
        break;
      case "add":
        if (this.newTitle.trim() !== "") {
          this.reminders.create({ title: this.newTitle.trim() });
        }
        this.newTitle = "";
        commands.focusField(this.newField);
        break;
      case "toggle": {
        const reminder = this.reminders.get(message.id);
        if (reminder !== undefined) {
          this.reminders.complete(message.id, reminder.completed === null);
        }
        break;
      }
      case "showCompleted":
        this.settings
          .set("showCompleted", message.on)
          .catch((error: unknown) => {
            console.error(`reminders: the setting: ${String(error)}`);
          });
        break;
      case "edit": {
        const reminder = this.reminders.get(message.id);
        this.draft = reminder && this.draftOf(reminder);
        break;
      }
      case "title":
      case "notes":
        this.change({ [message.kind]: message.text });
        break;
      case "hasDate":
        this.change(
          message.on
            ? { hasDate: true }
            : { hasDate: false, hasTime: false, alarm: false },
        );
        break;
      case "hasTime":
        this.change(
          message.on
            ? { hasDate: true, hasTime: true }
            : { hasTime: false, alarm: false },
        );
        break;
      case "alarm":
        this.change({ alarm: message.on && this.draft?.hasTime === true });
        break;
      case "shift":
        if (this.draft !== undefined) {
          this.change({ minutes: this.draft.minutes + message.minutes });
        }
        break;
      case "save":
        this.save();
        break;
      case "cancel":
        this.draft = undefined;
        break;
      case "delete":
        if (this.draft !== undefined) {
          this.reminders.delete(this.draft.id);
        }
        this.draft = undefined;
        break;
      case "dismiss":
        this.alerts = this.alerts.filter((alert) => alert.id !== message.id);
        break;
      case "answer":
        this.questions.answer(message.yes);
        break;
      case "ignore":
      case "changed":
        break;
      default:
        unreachable(message);
    }
  }

  private get zone(): string {
    return this.region.timeZone;
  }

  private draftOf(reminder: Reminder): Draft {
    const { due } = reminder;
    const now = civilAt(this.now(), this.zone);
    const base = {
      id: reminder.id,
      title: reminder.title,
      notes: reminder.notes,
      alarm: reminder.alarm,
      error: undefined,
    };
    if (due === null) {
      // Turning on a day starts at tomorrow, nine.
      const minutes = minutesOf(addDays(now.date, 1), {
        hour: DEFAULT_HOUR,
        minute: 0,
      });
      return { ...base, hasDate: false, hasTime: false, minutes };
    }
    if (due.kind === "date") {
      const date = parseDate(due.date) ?? now.date;
      return {
        ...base,
        hasDate: true,
        hasTime: false,
        minutes: minutesOf(date, { hour: DEFAULT_HOUR, minute: 0 }),
      };
    }
    const at = civilAt(due.at, this.zone);
    return {
      ...base,
      hasDate: true,
      hasTime: true,
      minutes: minutesOf(at.date, at.time),
    };
  }

  private change(change: Partial<Draft>): void {
    if (this.draft !== undefined) {
      this.draft = { ...this.draft, ...change, error: undefined };
    }
  }

  private dueOf(draft: Draft): Due | null {
    if (!draft.hasDate) {
      return null;
    }
    const { date, time } = civilOf(draft.minutes);
    if (!draft.hasTime) {
      return { kind: "date", date: formatDate(date) };
    }
    return {
      kind: "time",
      at: instantOf(date, time, this.zone),
      timeZone: this.zone,
    };
  }

  private save(): void {
    const draft = this.draft;
    if (draft === undefined) {
      return;
    }
    try {
      this.reminders.update(draft.id, {
        title: draft.title,
        notes: draft.notes,
        due: this.dueOf(draft),
        alarm: draft.alarm && draft.hasTime,
      });
      this.draft = undefined;
    } catch (error) {
      if (!(error instanceof ReminderError)) {
        throw error;
      }
      this.draft = { ...draft, error: error.message };
    }
  }

  view(): View<Msg> {
    const list = this.reminders.list(this.showCompleted, this.zone);
    return (
      <Stack sizing={FILL} style={{ backgroundColor: WHITE }}>
        <Column sizing={FILL} gap={GAP} padding={Insets.all(PADDING)}>
          <Row gap={TITLE_GAP} vertical="center" sizing={FILL_WIDTH}>
            <Label font={TITLE_FONT} color={ORANGE} sizing={FILL_WIDTH}>
              Reminders
            </Label>
            <Button
              colors={STEP}
              onTap={{ kind: "showCompleted", on: !this.showCompleted }}
            >
              {this.showCompleted ? "Hide Completed" : "Show Completed"}
            </Button>
          </Row>
          {this.alerts.map((alert) => this.alert(alert))}
          <TextField
            id={this.newField}
            text={this.newTitle}
            placeholder="New Reminder"
            font={ROW_FONT}
            color={TEXT}
            onChange={(text) => ({ kind: "newTitle", text })}
            onSubmit={() => ({ kind: "add" })}
            sizing={FILL_WIDTH}
            style={{ backgroundColor: FIELD, cornerRadius: FIELD_RADIUS }}
          />
          {list.length === 0 ? (
            <Label font={ROW_FONT} color={SECONDARY}>
              No Reminders
            </Label>
          ) : (
            <Scroll sizing={FILL}>
              <Column
                sizing={FILL_WIDTH}
                gap={SEPARATOR_HEIGHT}
                style={{ backgroundColor: SEPARATOR }}
              >
                {list.map((reminder) => this.row(reminder))}
              </Column>
            </Scroll>
          )}
        </Column>
        {this.draft !== undefined && this.sheet(this.draft)}
        {this.questions.current !== undefined && (
          <QuestionSheet
            question={this.questions.current}
            width={sheetWidth(this.width)}
            onAnswer={(yes): Msg => ({ kind: "answer", yes })}
            ignore={{ kind: "ignore" }}
          />
        )}
      </Stack>
    );
  }

  private alert(alert: Alert): View<Msg> {
    return (
      <Widget
        widget={
          new Tap<Msg>(
            { kind: "dismiss", id: alert.id },
            { padding: Insets.all(ALERT_PADDING) },
          )
        }
        sizing={FILL_WIDTH}
        style={{ backgroundColor: ORANGE, cornerRadius: ALERT_RADIUS }}
      >
        <Column gap={LINE_GAP} horizontal="start">
          <Label font={SMALL_FONT} color={WHITE}>
            Reminder
          </Label>
          <Label font={ALERT_TITLE_FONT} color={WHITE}>
            {alert.title}
          </Label>
        </Column>
      </Widget>
    );
  }

  private row(reminder: Reminder): View<Msg> {
    const done = reminder.completed !== null;
    const due = reminder.due && dueText(reminder.due, this.region, this.now());
    return (
      <Row
        sizing={FILL_WIDTH}
        gap={ROW_GAP}
        vertical="center"
        padding={Insets.all(ROW_PADDING)}
        style={{ backgroundColor: WHITE }}
      >
        <Widget
          widget={
            new Tap<Msg>(
              { kind: "toggle", id: reminder.id },
              { horizontal: "center", vertical: "center" },
            )
          }
          sizing={{ width: CIRCLE, height: CIRCLE }}
          style={{
            backgroundColor: done ? ORANGE : SECONDARY,
            cornerRadius: CIRCLE / 2,
          }}
        >
          {done ? (
            <Label font={CHECK_FONT} color={WHITE}>
              ✓
            </Label>
          ) : (
            <Stack
              sizing={{
                width: CIRCLE - 2 * CIRCLE_RING,
                height: CIRCLE - 2 * CIRCLE_RING,
              }}
              style={{
                backgroundColor: WHITE,
                cornerRadius: CIRCLE / 2 - CIRCLE_RING,
                pointerTransparent: true,
              }}
            />
          )}
        </Widget>
        <Widget
          widget={new Tap<Msg>({ kind: "edit", id: reminder.id })}
          sizing={FILL_WIDTH}
        >
          <Column gap={LINE_GAP} horizontal="start" sizing={FILL_WIDTH}>
            <Label font={ROW_FONT} color={done ? SECONDARY : TEXT}>
              {reminder.title === "" ? " " : reminder.title}
            </Label>
            {due !== null && (
              <Label
                font={SMALL_FONT}
                color={due[1] && !done ? RED : SECONDARY}
              >
                {reminder.alarm ? `⏰ ${due[0]}` : due[0]}
              </Label>
            )}
          </Column>
        </Widget>
      </Row>
    );
  }

  private switchRow(
    text: string,
    on: boolean,
    message: (on: boolean) => Msg,
  ): View<Msg> {
    return (
      <Widget widget={new Tap<Msg>(message(!on))} sizing={FILL_WIDTH}>
        <Row gap={TITLE_GAP} vertical="center" sizing={FILL_WIDTH}>
          <Label font={SHEET_SMALL_FONT} color={TEXT} sizing={FILL_WIDTH}>
            {text}
          </Label>
          <Toggle on={on} colors={TOGGLE} onChange={message} />
        </Row>
      </Widget>
    );
  }

  private sheet(draft: Draft): View<Msg> {
    const width = sheetWidth(this.width, SHEET_WIDTH);
    const { date, time } = civilOf(draft.minutes);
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
            <Row gap={SHEET_BUTTON_GAP} vertical="center" sizing={FILL_WIDTH}>
              <Button colors={STEP} onTap={{ kind: "cancel" }}>
                Cancel
              </Button>
              <Label
                font={SHEET_TITLE_FONT}
                color={TEXT}
                alignment={HorizontalAlignment.CENTER}
                sizing={FILL_WIDTH}
              >
                Details
              </Label>
              <Button colors={STEP} onTap={{ kind: "save" }}>
                Done
              </Button>
            </Row>
            <TextField
              text={draft.title}
              placeholder="Title"
              font={SHEET_FIELD_FONT}
              color={TEXT}
              onChange={(text) => ({ kind: "title", text })}
              onSubmit={() => ({ kind: "save" })}
              sizing={FILL_WIDTH}
              style={{ backgroundColor: FIELD, cornerRadius: FIELD_RADIUS }}
            />
            <TextField
              kind="multiLine"
              lines={NOTES_LINES}
              text={draft.notes}
              placeholder="Notes"
              font={SHEET_SMALL_FONT}
              color={TEXT}
              onChange={(text) => ({ kind: "notes", text })}
              sizing={FILL_WIDTH}
              style={{ backgroundColor: FIELD, cornerRadius: FIELD_RADIUS }}
            />
            {this.switchRow("Date", draft.hasDate, (on) => ({
              kind: "hasDate",
              on,
            }))}
            {draft.hasDate && (
              <Stepper
                text={formatDay(date, this.region, {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
                width={DAY_WIDTH}
                onPrevious={{ kind: "shift", minutes: -MINUTES_PER_DAY }}
                onNext={{ kind: "shift", minutes: MINUTES_PER_DAY }}
              />
            )}
            {this.switchRow("Time", draft.hasTime, (on) => ({
              kind: "hasTime",
              on,
            }))}
            {draft.hasTime && (
              <Stepper
                text={formatTime(time, this.region)}
                width={TIME_WIDTH}
                onPrevious={{ kind: "shift", minutes: -TIME_STEP }}
                onNext={{ kind: "shift", minutes: TIME_STEP }}
              />
            )}
            {draft.hasTime &&
              this.switchRow("Alarm", draft.alarm, (on) => ({
                kind: "alarm",
                on,
              }))}
            {draft.error !== undefined && (
              <Label font={SMALL_FONT} color={RED}>
                {draft.error}
              </Label>
            )}
            <Button colors={DANGER} onTap={{ kind: "delete" }}>
              Delete Reminder
            </Button>
          </Column>
        </Widget>
      </Widget>
    );
  }
}
