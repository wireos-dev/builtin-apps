// The calendar's screen: a month of days, a week or a day of hours, the
// sheet an event is made and changed in, and the question asked before
// an AI agent changes the calendar.

import {
  type App,
  type Borrowed,
  type Capabilities,
  Column as ColumnWidget,
  type Commands,
  type Constraints,
  type EventCx,
  FieldId,
  type Font,
  HorizontalAlignment,
  Insets,
  type LayerId,
  type LayoutCx,
  type Response,
  ScrollId,
  type Size,
  type View,
  type ViewportSize,
  WidgetMut,
  type WidgetPointer,
  type WidgetView,
  hex,
  rgba,
  unreachable,
} from "viewwire";
import { views } from "viewwire/jsx";
import { Questions } from "../../shared/src/confirm.ts";
import {
  type CivilDate,
  type CivilTime,
  type DateString,
  addDays,
  addMonths,
  civilAt,
  dateAt,
  daysBetween,
  MINUTES_PER_DAY,
  formatDate,
  instantOf,
  parseDate,
  sameDate,
  startOfDay,
  startOfWeek,
} from "../../shared/src/dates.ts";
import {
  type Region,
  formatDay,
  formatTime,
  type RegionInput,
  regionOf,
  weekdayNames,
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
import { Settings } from "wireos";
import {
  type Calendar,
  CalendarError,
  type CalendarEvent,
  type EventTime,
} from "./events.ts";
import {
  CALENDAR_SETTINGS,
  type CalendarSettings,
  withSettings,
} from "./settings.ts";

export type Msg =
  | { readonly kind: "previous" }
  | { readonly kind: "next" }
  | { readonly kind: "today" }
  | { readonly kind: "openDay"; readonly date: DateString }
  | { readonly kind: "show"; readonly mode: Mode }
  | {
      readonly kind: "newEvent";
      readonly hour?: number;
      readonly date?: DateString;
    }
  | {
      readonly kind: "pressHours";
      readonly date: DateString;
      readonly quarter: number;
    }
  | { readonly kind: "holdHours"; readonly press: number }
  | { readonly kind: "dragHours"; readonly quarter: number }
  | { readonly kind: "releaseHours"; readonly quarter: number }
  | { readonly kind: "cancelHours" }
  | { readonly kind: "editEvent"; readonly id: string }
  | { readonly kind: "title"; readonly text: string }
  | { readonly kind: "allDay"; readonly on: boolean }
  | { readonly kind: "shiftDay"; readonly end: boolean; readonly days: number }
  | {
      readonly kind: "shiftTime";
      readonly end: boolean;
      readonly minutes: number;
    }
  | { readonly kind: "save" }
  | { readonly kind: "cancel" }
  | { readonly kind: "delete" }
  | { readonly kind: "answer"; readonly yes: boolean }
  | { readonly kind: "ignore" }
  | { readonly kind: "changed" };

/** What the calendar shows: a month, a week, or a day. */
export type Mode = "month" | "week" | "day";

const { Button, Column, Label, Row, Scroll, Stack, TextField, Toggle, Widget } =
  views<Msg>();

const WHITE = hex(0xffffff);
const TEXT = hex(0x1c1c1e);
const SECONDARY = hex(0x8e8e93);
const SEPARATOR = hex(0xe5e5ea);
const RED = hex(0xff3b30);
const EVENT_BACKGROUND = hex(0xdce9ff);
const EVENT_TEXT = hex(0x0b4fc2);
const FIELD = hex(0xf2f2f7);
const BUTTON = STEP;
/** The segment of the mode that is shown. */
const SELECTED = {
  background: hex(0x007aff),
  pressedBackground: hex(0x0062cc),
  text: WHITE,
};
const DANGER = { ...STEP, text: RED };
/** The button that makes an event, the one on the screen under glass. */
const CREATE = SELECTED;
/** How long after every band of light's moment the band of the button's
 * glass crosses it: with the rainbow through WireOS's prompt field under
 * the app, its FIELD_SHINE_DELAY_MS, after the bands that cross the
 * home screen's icons, so that every glint on the screen comes at one
 * moment. Picked for that. */
export const CREATE_SHINE_DELAY_MS = 800;
const TOGGLE = { off: hex(0xe5e5ea), on: hex(0x34c759), knob: WHITE };

/** The sizes of the text styles of iOS's Human Interface Guidelines: the
 * title, Title 2's 22, bold; the days' numbers and names, Footnote's
 * 13; and events in small boxes and the smallest labels, Caption 2's
 * 11. */
const TITLE_FONT: Font = { size: 22, weight: 700 };
const DAY_FONT: Font = { size: 13 };
const CHIP_FONT: Font = { size: 11 };
const SMALL_FONT: Font = { size: 11 };

// The measures here are in logical pixels, picked near those of iOS's and
// macOS's Calendar; nothing was measured for them unless a comment says
// so.

/** How tall an hour of a day is, and how wide the times at its left. */
export const HOUR_HEIGHT = 48;
const GUTTER = 64;
/** The space between the times and the hours. */
const GUTTER_GAP = 8;
/** The space around the screen's contents, and between its parts. */
const PAD = 12;
const GAP = 8;
/** The space between the segments of the modes. */
const SEGMENT_GAP = 2;
/** The height of a line of `CHIP_FONT` in a day of the month. */
const CHIP_HEIGHT = 16;
/** The lines between days and weeks, and at the top of each hour: a
 * hairline. */
const HAIRLINE = 1;
/** A day of the month: the space around its contents and between them,
 * and the red circle around today's number, as iOS draws it. */
const CELL_PADDING = 4;
const CELL_GAP = 2;
const TODAY_CIRCLE = 24;
/** How many weeks a month shows: six, enough for a month of 31 days that
 * starts on the last day of a week. */
const MONTH_WEEKS = 6;
/** The height above the month's grid and below it, which the grid's
 * rows do not have: the padding, the header in one row, the names of the
 * days, and the gaps. Estimated, since the app cannot measure text. */
const MONTH_CHROME = 146;
/** The corners of an all-day event's line in a day of the month, and of
 * an event elsewhere. */
const CHIP_RADIUS = 3;
const EVENT_RADIUS = 4;
/** The space inside an event's box, and between two boxes side by side
 * or one above the other. */
const EVENT_PADDING = 4;
const EVENT_GAP = 2;
/** The lines of an event's box: its title and its time. */
const EVENT_LINE_GAP = 1;
/** The room left at the right of a day's events, so that a tap there
 * reaches the hours under them. */
const EVENT_MARGIN = 4;
/** The least an event's box is drawn: as long as 20 minutes, and 8 by
 * 12, so that a short one is still seen and tapped. */
const SHORTEST_EVENT_MINUTES = 20;
const NARROWEST_EVENT = 8;
const LOWEST_EVENT = 12;
/** The line of the time it is now: its dot, and the line's thickness. */
const NOW_DOT = 8;
const NOW_LINE = 2;
/** The hour a day's hours are scrolled to, one hour above, when it is
 * not today: eight in the morning, where a working day begins. */
const WORKDAY_HOUR = 8;
/** The hour a new event on another day starts at, and that an all-day
 * event takes if it stops being all-day: nine, for an hour. */
const DEFAULT_HOUR = 9;
/** The event's sheet is wider than a question, for the steppers of the
 * day and the time side by side; and the width of their values,
 * "Wed, Dec 31" and "12:45 PM". */
const EVENT_SHEET_WIDTH = 400;
const DAY_WIDTH = 110;
const TIME_WIDTH = 76;
/** The space between a when's label and its steppers, and between the
 * two steppers. */
const WHEN_GAP = 4;
const STEPPER_GAP = 12;
/** The corners of a text field. */
const FIELD_RADIUS = 8;
/** The steps of the pickers in the sheet, and of a range of hours
 * selected by dragging. */
const TIME_STEP = 15;
/** How tall a quarter of an hour is, and how many a day has. */
const QUARTER = (HOUR_HEIGHT * TIME_STEP) / 60;
const QUARTERS = MINUTES_PER_DAY / TIME_STEP;
const QUARTERS_PER_HOUR = 60 / TIME_STEP;
/** How long a press on a day's hours is held still before a drag
 * selects hours instead of scrolling them: between Android's long-press
 * timeout, 400 ms, and iOS's, 500 ms. */
export const LONG_PRESS_MS = 450;
/** iOS's system blue, a quarter opaque, so that the hours show through. */
const SELECTION_BACKGROUND = rgba(0, 0x7a / 0xff, 1, 0.25);

/** A screen narrower than this, in logical pixels, has the header in
 * two rows: the one row of modes and steps is about 445 wide at these
 * fonts (measured on the web display), which with the padding does not
 * fit a phone held upright, 375 to 440 wide. */
export const NARROW_WIDTH = 480;
/** How much taller the header is in two rows: a button's height, 36 at
 * the button's font and padding, and the gap between the rows. */
const BUTTON_HEIGHT = 36;
const NARROW_EXTRA = BUTTON_HEIGHT + GAP;

const FILL = { width: "fill", height: "fill" } as const;
const FILL_WIDTH = { width: "fill", height: "fit" } as const;

/** An event as the sheet edits it, in the user's time zone. */
interface Draft {
  readonly id: string | undefined;
  readonly title: string;
  readonly allDay: boolean;
  /** The start and the end, in minutes since 1970-01-01 00:00 on the
   * user's clock. */
  readonly start: number;
  readonly end: number;
  readonly error: string | undefined;
}

function minutesOf(date: CivilDate, time: CivilTime): number {
  return (
    daysBetween({ year: 1970, month: 1, day: 1 }, date) * MINUTES_PER_DAY +
    time.hour * 60 +
    time.minute
  );
}

function civilOf(minutes: number): { date: CivilDate; time: CivilTime } {
  const days = Math.floor(minutes / MINUTES_PER_DAY);
  const left = minutes - days * MINUTES_PER_DAY;
  return {
    date: addDays({ year: 1970, month: 1, day: 1 }, days),
    time: { hour: Math.floor(left / 60), minute: left % 60 },
  };
}

/**
 * A press on a day's hours: where it went down, in quarters of an hour
 * since the day's start, and where it is. Held still long enough, it is
 * `held`, and a drag then selects the quarters from `anchor` to `at`.
 */
interface Selection {
  readonly date: DateString;
  readonly anchor: number;
  readonly at: number;
  readonly held: boolean;
  /** Tells this press from earlier ones, whose timers may still fire. */
  readonly press: number;
}

/** The first quarter of a selection and the one after its last. */
function rangeOf(selection: Selection): [number, number] {
  const { anchor, at } = selection;
  return [Math.min(anchor, at), Math.max(anchor, at) + 1];
}

export interface CalendarAppOptions {
  /** The time now, in milliseconds since the Unix epoch. */
  readonly now?: () => number;
  /** The user's settings of the calendar; the defaults without. */
  readonly settings?: Settings<CalendarSettings>;
  /** The questions the calendar's tools ask before a change, which the
   * screen shows. */
  readonly questions?: Questions;
}

/** The calendar's screen over `calendar`'s events. */
export class CalendarApp implements App<Msg> {
  private readonly now: () => number;
  readonly settings: Settings<CalendarSettings>;
  readonly questions: Questions;
  /** What the display last said of where the user is. */
  private regionInput: RegionInput = {};
  private region: Region = regionOf();
  private instant: number;
  private mode: Mode = "month";
  /** The day shown, or a day of the month shown. */
  private shown: CivilDate;
  /** Whether the user has not moved from today, which a change of time
   * zone then follows. */
  private atToday = true;
  private draft: Draft | undefined;
  private selection: Selection | undefined;
  private presses = 0;
  /** Until the display says it, a small tablet held sideways, picked so
   * that the first frame has the header in one row. */
  private viewport: ViewportSize = [800, 600];
  readonly titleField = FieldId.create();
  readonly hours = ScrollId.create();

  constructor(
    readonly calendar: Calendar,
    options: CalendarAppOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.settings = options.settings ?? Settings.local(CALENDAR_SETTINGS);
    this.questions = options.questions ?? new Questions();
    this.region = this.regionNow();
    this.instant = this.now();
    this.shown = this.today();
  }

  /** Where the user is, as the display says, with the first day of the
   * week and the hours as the user set them. */
  private regionNow(): Region {
    return regionOf(
      withSettings(this.regionInput, {
        firstDayOfWeek: this.settings.get("firstDayOfWeek"),
        hourCycle: this.settings.get("hourCycle"),
      }),
    );
  }

  /** Where the user is, as the screen shows days and times. */
  get userRegion(): Region {
    return this.region;
  }

  private today(): CivilDate {
    return dateAt(this.instant, this.region.timeZone);
  }

  connect(send: (message: Msg) => void): void {
    // Changes made elsewhere, as by an agent, are shown at once.
    this.calendar.onChange(() => send({ kind: "changed" }));
    this.settings.onChange(() => {
      this.region = this.regionNow();
      send({ kind: "changed" });
    });
    this.questions.onChange(() => send({ kind: "changed" }));
  }

  capabilitiesChanged(capabilities: Capabilities): void {
    this.regionInput = capabilities.region;
    this.region = this.regionNow();
    if (this.atToday) {
      this.shown = this.today();
    }
  }

  viewportChanged(viewport: ViewportSize): void {
    this.viewport = viewport;
  }

  tickInterval(): number {
    return 30_000;
  }

  tick(): void {
    const today = this.today();
    this.instant = this.now();
    if (this.atToday && !sameDate(today, this.today())) {
      this.shown = this.today();
    }
  }

  update(message: Msg, commands: Commands<Msg>): void {
    switch (message.kind) {
      case "previous":
      case "next": {
        const step = message.kind === "next" ? 1 : -1;
        this.shown =
          this.mode === "month"
            ? addMonths(this.shown, step)
            : addDays(this.shown, this.mode === "week" ? 7 * step : step);
        this.atToday = false;
        break;
      }
      case "today":
        this.shown = this.today();
        this.atToday = true;
        if (this.mode !== "month") {
          this.scrollToHour(commands, civilAt(this.now(), this.zone).time.hour);
        }
        break;
      case "openDay": {
        this.shown = parseDate(message.date) ?? this.shown;
        this.atToday = sameDate(this.shown, this.today());
        this.mode = "day";
        this.scrollToHour(commands, WORKDAY_HOUR);
        break;
      }
      case "show":
        if (this.mode !== message.mode && message.mode !== "month") {
          // Hours begin where the day is now, or where a working day does.
          const now = civilAt(this.now(), this.zone);
          const inView =
            message.mode === "week"
              ? sameDate(this.weekStart(this.shown), this.weekStart(now.date))
              : sameDate(this.shown, now.date);
          this.scrollToHour(commands, inView ? now.time.hour : WORKDAY_HOUR);
        }
        this.mode = message.mode;
        break;
      case "newEvent":
        this.draft = this.newDraft(
          message.hour,
          message.date === undefined ? undefined : parseDate(message.date),
        );
        commands.focusField(this.titleField);
        break;
      case "pressHours":
        this.presses += 1;
        this.selection = {
          date: message.date,
          anchor: message.quarter,
          at: message.quarter,
          held: false,
          press: this.presses,
        };
        commands.after(LONG_PRESS_MS, {
          kind: "holdHours",
          press: this.presses,
        });
        break;
      case "holdHours":
        if (this.selection?.press === message.press) {
          this.selection = { ...this.selection, held: true };
        }
        break;
      case "dragHours":
        if (this.selection?.held) {
          this.selection = { ...this.selection, at: message.quarter };
        }
        break;
      case "releaseHours":
        this.release(message.quarter, commands);
        break;
      case "cancelHours":
        this.selection = undefined;
        break;
      case "editEvent": {
        const event = this.calendar.get(message.id);
        this.draft = event && this.draftOf(event);
        break;
      }
      case "title":
        this.edit({ title: message.text });
        break;
      case "allDay":
        this.edit({ allDay: message.on });
        break;
      case "shiftDay":
        this.shift(message.end, message.days * MINUTES_PER_DAY);
        break;
      case "shiftTime":
        this.shift(message.end, message.minutes);
        break;
      case "save":
        this.save();
        break;
      case "cancel":
        this.draft = undefined;
        break;
      case "delete":
        if (this.draft?.id !== undefined) {
          this.calendar.delete(this.draft.id);
        }
        this.draft = undefined;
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

  /** Ends a press on a day's hours: a tap makes an event of an hour at
   * the hour tapped, and a selection one of the hours selected. */
  private release(quarter: number, commands: Commands<Msg>): void {
    const selection = this.selection;
    this.selection = undefined;
    const day = selection && parseDate(selection.date);
    if (selection === undefined || day === undefined) {
      return;
    }
    if (selection.held) {
      const [first, last] = rangeOf({ ...selection, at: quarter });
      const midnight = minutesOf(day, { hour: 0, minute: 0 });
      this.draft = {
        ...this.newDraft(undefined, day),
        start: midnight + first * TIME_STEP,
        end: midnight + last * TIME_STEP,
      };
    } else {
      const hour = Math.floor((selection.anchor * TIME_STEP) / 60);
      this.draft = this.newDraft(hour, day);
    }
    commands.focusField(this.titleField);
  }

  private get zone(): string {
    return this.region.timeZone;
  }

  private scrollToHour(commands: Commands<Msg>, hour: number): void {
    commands.scrollTo(this.hours, Math.max(hour - 1, 0) * HOUR_HEIGHT);
  }

  /** The first day of the week that `day` is in, where the user is. */
  private weekStart(day: CivilDate): CivilDate {
    return startOfWeek(day, this.region.firstDayOfWeek);
  }

  /** A new event on `date`, or else on the day shown, at `hour`, or
   * else after the hour it is now, today, or at 9:00. */
  private newDraft(hour: number | undefined, date?: CivilDate): Draft {
    const now = civilAt(this.now(), this.zone);
    const day = date ?? this.shown;
    const start =
      hour !== undefined
        ? { hour, minute: 0 }
        : sameDate(day, now.date)
          ? // The next hour, or the last of the day late at night.
            { hour: Math.min(now.time.hour + 1, 23), minute: 0 }
          : { hour: DEFAULT_HOUR, minute: 0 };
    const from = minutesOf(day, start);
    return {
      id: undefined,
      title: "",
      allDay: false,
      start: from,
      end: from + this.settings.get("eventMinutes"),
      error: undefined,
    };
  }

  private draftOf(event: CalendarEvent): Draft {
    const { time } = event;
    const base = { id: event.id, title: event.title, error: undefined };
    if (time.kind === "allDay") {
      const [first, last] = [
        parseDate(time.startDate),
        parseDate(time.endDate),
      ];
      // The times are what the sheet shows if the event stops being
      // all-day.
      return {
        ...base,
        allDay: true,
        start: minutesOf(first ?? this.shown, {
          hour: DEFAULT_HOUR,
          minute: 0,
        }),
        end: minutesOf(last ?? this.shown, {
          hour: DEFAULT_HOUR + 1,
          minute: 0,
        }),
      };
    }
    const [start, end] = [
      civilAt(time.start, this.zone),
      civilAt(time.end, this.zone),
    ];
    return {
      ...base,
      allDay: false,
      start: minutesOf(start.date, start.time),
      end: minutesOf(end.date, end.time),
    };
  }

  private edit(change: Partial<Draft>): void {
    if (this.draft !== undefined) {
      this.draft = { ...this.draft, ...change, error: undefined };
    }
  }

  /** Moves the start, and the end with it, or the end alone, which
   * stays after the start. */
  private shift(end: boolean, minutes: number): void {
    const draft = this.draft;
    if (draft === undefined) {
      return;
    }
    if (end) {
      this.edit({ end: Math.max(draft.end + minutes, draft.start) });
    } else {
      this.edit({ start: draft.start + minutes, end: draft.end + minutes });
    }
  }

  private timeOf(draft: Draft): EventTime {
    const [start, end] = [civilOf(draft.start), civilOf(draft.end)];
    if (draft.allDay) {
      return {
        kind: "allDay",
        startDate: formatDate(start.date),
        endDate: formatDate(end.date),
      };
    }
    return {
      kind: "timed",
      start: instantOf(start.date, start.time, this.zone),
      end: instantOf(end.date, end.time, this.zone),
      timeZone: this.zone,
    };
  }

  private save(): void {
    const draft = this.draft;
    if (draft === undefined) {
      return;
    }
    const fields = {
      title: draft.title.trim() === "" ? "New Event" : draft.title,
      time: this.timeOf(draft),
    };
    try {
      if (draft.id === undefined) {
        this.calendar.create(fields);
      } else {
        this.calendar.update(draft.id, fields);
      }
      this.draft = undefined;
    } catch (error) {
      if (!(error instanceof CalendarError)) {
        throw error;
      }
      this.draft = { ...draft, error: error.message };
    }
  }

  view(): View<Msg> {
    return (
      <Stack sizing={FILL} style={{ backgroundColor: WHITE }}>
        {this.mode === "month"
          ? this.monthView()
          : this.mode === "week"
            ? this.weekView()
            : this.dayView()}
        {this.draft !== undefined && this.sheet(this.draft)}
        {this.questions.current !== undefined && (
          <QuestionSheet
            question={this.questions.current}
            width={sheetWidth(this.viewport[0])}
            onAnswer={(yes): Msg => ({ kind: "answer", yes })}
            ignore={{ kind: "ignore" }}
          />
        )}
      </Stack>
    );
  }

  /** Whether the screen is too narrow for the header in one row. */
  private get narrow(): boolean {
    return this.viewport[0] < NARROW_WIDTH;
  }

  /** The modes to choose from, the steps, and the title below them. On
   * a narrow screen, the modes with Today and + above, and the title
   * with ‹ and › below. */
  private header(title: string): View<Msg> {
    const modes: [Mode, string][] = [
      ["day", "Day"],
      ["week", "Week"],
      ["month", "Month"],
    ];
    const modeButtons = (
      <Row gap={SEGMENT_GAP}>
        {modes.map(([mode, name]) => (
          <Button
            colors={mode === this.mode ? SELECTED : BUTTON}
            onTap={{ kind: "show", mode }}
          >
            {name}
          </Button>
        ))}
      </Row>
    );
    const titleLabel = (
      <Label font={TITLE_FONT} color={TEXT} sizing={FILL_WIDTH}>
        {title}
      </Label>
    );
    const previous = (
      <Button colors={BUTTON} onTap={{ kind: "previous" }}>
        ‹
      </Button>
    );
    const today = (
      <Button colors={BUTTON} onTap={{ kind: "today" }}>
        Today
      </Button>
    );
    const next = (
      <Button colors={BUTTON} onTap={{ kind: "next" }}>
        ›
      </Button>
    );
    const create = (
      <Button
        colors={CREATE}
        gloss
        shineDelayMs={CREATE_SHINE_DELAY_MS}
        onTap={{ kind: "newEvent" }}
      >
        +
      </Button>
    );
    if (this.narrow) {
      return (
        <Column gap={GAP} sizing={FILL_WIDTH}>
          <Row gap={GAP} vertical="center" sizing={FILL_WIDTH}>
            {modeButtons}
            <Column sizing={FILL_WIDTH} />
            {today}
            {create}
          </Row>
          <Row gap={GAP} vertical="center" sizing={FILL_WIDTH}>
            {titleLabel}
            {previous}
            {next}
          </Row>
        </Column>
      );
    }
    return (
      <Column gap={GAP} sizing={FILL_WIDTH}>
        <Row gap={GAP} vertical="center" sizing={FILL_WIDTH}>
          {modeButtons}
          <Column sizing={FILL_WIDTH} />
          <Row gap={GAP} vertical="center">
            {previous}
            {today}
            {next}
            {create}
          </Row>
        </Row>
        {titleLabel}
      </Column>
    );
  }

  /** The events on each day from `first`, for `count` days. */
  private eventsByDay(first: CivilDate, count: number): CalendarEvent[][] {
    const last = addDays(first, count - 1);
    const events = this.calendar.listDays(
      formatDate(first),
      formatDate(last),
      this.zone,
    );
    return Array.from({ length: count }, (_, index) => {
      const day = addDays(first, index);
      const [from, to] = [
        startOfDay(day, this.zone),
        startOfDay(addDays(day, 1), this.zone),
      ];
      const text = formatDate(day);
      return events.filter(({ time }) =>
        time.kind === "allDay"
          ? time.startDate <= text && time.endDate >= text
          : time.start < to && (time.end > from || time.start >= from),
      );
    });
  }

  private monthView(): View<Msg> {
    const first = this.weekStart({ ...this.shown, day: 1 });
    const byDay = this.eventsByDay(first, MONTH_WEEKS * 7);
    const title = formatDay(this.shown, this.region, {
      month: "long",
      year: "numeric",
    });
    const header = MONTH_CHROME + (this.narrow ? NARROW_EXTRA : 0);
    const cellHeight = (this.viewport[1] - header) / MONTH_WEEKS;
    // Under the number, at the top of the cell, as many lines of events
    // as fit.
    const number = TODAY_CIRCLE + CELL_PADDING + CELL_GAP;
    const chips = Math.max(
      Math.floor((cellHeight - number) / (CHIP_HEIGHT + CELL_GAP)),
      1,
    );
    const weeks = Array.from({ length: MONTH_WEEKS }, (_, week) =>
      Array.from({ length: 7 }, (_, day) => week * 7 + day),
    );
    return (
      <Column sizing={FILL} gap={GAP} padding={Insets.all(PAD)}>
        {this.header(title)}
        <Row sizing={FILL_WIDTH}>
          {weekdayNames(this.region).map((name) => (
            <Label
              font={SMALL_FONT}
              color={SECONDARY}
              alignment={HorizontalAlignment.CENTER}
              sizing={FILL_WIDTH}
            >
              {name}
            </Label>
          ))}
        </Row>
        <Column
          sizing={FILL}
          gap={HAIRLINE}
          style={{ backgroundColor: SEPARATOR }}
        >
          {weeks.map((days) => (
            <Row sizing={FILL} gap={HAIRLINE}>
              {days.map((index) =>
                this.dayCell(addDays(first, index), byDay[index] ?? [], chips),
              )}
            </Row>
          ))}
        </Column>
      </Column>
    );
  }

  private dayCell(
    day: CivilDate,
    events: CalendarEvent[],
    chips: number,
  ): View<Msg> {
    const today = sameDate(day, this.today());
    const inMonth = day.month === this.shown.month;
    const number = String(day.day);
    const shown = events.length > chips ? events.slice(0, chips - 1) : events;
    const more = events.length - shown.length;
    return (
      <Widget
        widget={new Tap<Msg>({ kind: "openDay", date: formatDate(day) })}
        sizing={FILL}
        style={{ backgroundColor: WHITE, clipsChildren: true }}
      >
        <Column
          sizing={FILL}
          gap={CELL_GAP}
          padding={Insets.all(CELL_PADDING)}
          horizontal="start"
          vertical="start"
        >
          {today ? (
            <Stack
              sizing={{ width: TODAY_CIRCLE, height: TODAY_CIRCLE }}
              style={{ backgroundColor: RED, cornerRadius: TODAY_CIRCLE / 2 }}
            >
              <Label font={DAY_FONT} color={WHITE}>
                {number}
              </Label>
            </Stack>
          ) : (
            <Label font={DAY_FONT} color={inMonth ? TEXT : SECONDARY}>
              {number}
            </Label>
          )}
          {shown.map((event) => this.chip(event))}
          {more > 0 && (
            <Label font={CHIP_FONT} color={SECONDARY}>
              {`+${more} more`}
            </Label>
          )}
        </Column>
      </Widget>
    );
  }

  private chip(event: CalendarEvent): View<Msg> {
    const { time } = event;
    const text =
      time.kind === "allDay"
        ? event.title
        : `${formatTime(civilAt(time.start, this.zone).time, this.region)} ${event.title}`;
    return (
      <Label
        font={CHIP_FONT}
        color={EVENT_TEXT}
        sizing={FILL_WIDTH}
        style={
          time.kind === "allDay"
            ? { backgroundColor: EVENT_BACKGROUND, cornerRadius: CHIP_RADIUS }
            : {}
        }
      >
        {text}
      </Label>
    );
  }

  /** The all-day events of `events`, and the timed ones. */
  private split(events: CalendarEvent[]): [CalendarEvent[], CalendarEvent[]] {
    const allDay = events.filter((event) => event.time.kind === "allDay");
    const timed = events.filter((event) => event.time.kind === "timed");
    return [allDay, timed];
  }

  /** An all-day event, which opens in the sheet when tapped. */
  private allDayBar(event: CalendarEvent, font: Font): View<Msg> {
    return (
      <Widget
        widget={new Tap<Msg>({ kind: "editEvent", id: event.id })}
        sizing={FILL_WIDTH}
        style={{
          backgroundColor: EVENT_BACKGROUND,
          cornerRadius: EVENT_RADIUS,
          clipsChildren: true,
        }}
      >
        <Label font={font} color={EVENT_TEXT}>
          {` ${event.title}`}
        </Label>
      </Widget>
    );
  }

  private dayView(): View<Msg> {
    const [allDay, timed] = this.split(
      this.eventsByDay(this.shown, 1)[0] ?? [],
    );
    const title = formatDay(this.shown, this.region, {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    const width = this.viewport[0] - 2 * PAD - GUTTER;
    return (
      <Column sizing={FILL} gap={GAP} padding={Insets.all(PAD)}>
        {this.header(title)}
        {allDay.length > 0 && (
          <Column gap={EVENT_GAP} sizing={FILL_WIDTH}>
            {allDay.map((event) => this.allDayBar(event, DAY_FONT))}
          </Column>
        )}
        <Scroll id={this.hours} held={this.isHeld()} sizing={FILL}>
          <Stack
            sizing={{ width: "fill", height: 24 * HOUR_HEIGHT }}
            horizontal="start"
            vertical="start"
          >
            <Row sizing={FILL}>
              {this.hourLabels()}
              {this.hoursOf(this.shown)}
            </Row>
            {this.boxes(timed, this.shown, GUTTER, width - EVENT_MARGIN)}
            {this.selectionBox(this.shown, GUTTER, width - EVENT_MARGIN)}
            {sameDate(this.shown, this.today()) &&
              this.nowLine(
                this.shown,
                GUTTER - NOW_DOT / 2,
                width + NOW_DOT / 2,
              )}
          </Stack>
        </Scroll>
      </Column>
    );
  }

  /**
   * A week of hours, a column for each day: its name and number, which
   * open the day, its all-day events, and its timed events where their
   * times are. A tap on an hour makes an event on that day then.
   */
  private weekView(): View<Msg> {
    const first = this.weekStart(this.shown);
    const days = Array.from({ length: 7 }, (_, index) => addDays(first, index));
    const byDay = this.eventsByDay(first, 7).map((events) =>
      this.split(events),
    );
    const title = formatDay(this.shown, this.region, {
      month: "long",
      year: "numeric",
    });
    // Seven columns, with a line between each two.
    const column = (this.viewport[0] - 2 * PAD - GUTTER - 6 * HAIRLINE) / 7;
    const left = (index: number) => GUTTER + index * (column + HAIRLINE);
    const names = weekdayNames(this.region);
    const hasAllDay = byDay.some(([allDay]) => allDay.length > 0);
    const today = days.findIndex((day) => sameDate(day, this.today()));
    return (
      <Column sizing={FILL} gap={GAP} padding={Insets.all(PAD)}>
        {this.header(title)}
        <Row sizing={FILL_WIDTH} gap={HAIRLINE}>
          <Column sizing={{ width: GUTTER - HAIRLINE, height: "fit" }} />
          {days.map((day, index) => this.weekdayHead(day, names[index] ?? ""))}
        </Row>
        {hasAllDay && (
          <Row sizing={FILL_WIDTH} gap={HAIRLINE}>
            <Column sizing={{ width: GUTTER - HAIRLINE, height: "fit" }} />
            {byDay.map(([allDay]) => (
              <Column gap={EVENT_GAP} sizing={FILL_WIDTH}>
                {allDay.map((event) => this.allDayBar(event, CHIP_FONT))}
              </Column>
            ))}
          </Row>
        )}
        <Scroll id={this.hours} held={this.isHeld()} sizing={FILL}>
          <Stack
            sizing={{ width: "fill", height: 24 * HOUR_HEIGHT }}
            horizontal="start"
            vertical="start"
          >
            <Row sizing={FILL}>
              {this.hourLabels()}
              <Row
                sizing={FILL}
                gap={HAIRLINE}
                style={{ backgroundColor: SEPARATOR }}
              >
                {days.map((day) => this.hoursOf(day))}
              </Row>
            </Row>
            {days.flatMap((day, index) =>
              this.boxes(byDay[index]?.[1] ?? [], day, left(index), column),
            )}
            {days.map((day, index) =>
              this.selectionBox(day, left(index), column),
            )}
            {today >= 0 &&
              this.nowLine(
                days[today] ?? this.shown,
                left(today) - NOW_DOT / 2,
                column + NOW_DOT / 2,
              )}
          </Stack>
        </Scroll>
      </Column>
    );
  }

  /** A day's name and number over its column of a week, which open the
   * day; today's number is in a red circle. */
  private weekdayHead(day: CivilDate, name: string): View<Msg> {
    const number = String(day.day);
    const today = sameDate(day, this.today());
    return (
      <Widget
        widget={new Tap<Msg>({ kind: "openDay", date: formatDate(day) })}
        sizing={FILL_WIDTH}
      >
        <Column gap={CELL_GAP} sizing={FILL_WIDTH}>
          <Label
            font={SMALL_FONT}
            color={SECONDARY}
            alignment={HorizontalAlignment.CENTER}
            sizing={FILL_WIDTH}
          >
            {name}
          </Label>
          {/* Every number is as tall as today's circle, so that the
              names line up. */}
          <Stack sizing={{ width: "fill", height: TODAY_CIRCLE }}>
            <Stack
              sizing={{ width: TODAY_CIRCLE, height: TODAY_CIRCLE }}
              style={
                today
                  ? { backgroundColor: RED, cornerRadius: TODAY_CIRCLE / 2 }
                  : {}
              }
            >
              <Label font={DAY_FONT} color={today ? WHITE : TEXT}>
                {number}
              </Label>
            </Stack>
          </Stack>
        </Column>
      </Widget>
    );
  }

  /** The times of the hours, down the left of a day or a week. */
  private hourLabels(): View<Msg> {
    return (
      <Column sizing={{ width: GUTTER, height: "fill" }}>
        {Array.from({ length: 24 }, (_, hour) => (
          <Column
            sizing={{ width: GUTTER - GUTTER_GAP, height: HOUR_HEIGHT }}
            vertical="start"
          >
            <Label
              font={SMALL_FONT}
              color={SECONDARY}
              alignment={HorizontalAlignment.RIGHT}
              sizing={FILL_WIDTH}
            >
              {hour === 0 ? "" : formatTime({ hour, minute: 0 }, this.region)}
            </Label>
          </Column>
        ))}
      </Column>
    );
  }

  /** Whether a press on the hours selects them, which holds them from
   * scrolling. */
  private isHeld(): boolean {
    return this.selection?.held ?? false;
  }

  /** The hours of `day`, a quarter of an hour at a time, with a line at
   * the top of each hour: a tap makes an event then, and a drag after a
   * long press selects the hours of one. */
  private hoursOf(day: CivilDate): View<Msg> {
    const date = formatDate(day);
    return (
      <Widget
        widget={new HoursPad(date)}
        sizing={FILL}
        style={{ backgroundColor: WHITE }}
      >
        {Array.from({ length: QUARTERS }, (_, quarter) => (
          <Column sizing={{ width: "fill", height: QUARTER }} vertical="start">
            {quarter % QUARTERS_PER_HOUR === 0 && (
              <Column
                sizing={{ width: "fill", height: HAIRLINE }}
                style={{ backgroundColor: SEPARATOR }}
              />
            )}
          </Column>
        ))}
      </Widget>
    );
  }

  /** The hours selected on `day`, if any, as a translucent box with
   * their times, `width` wide at `left`. */
  private selectionBox(
    day: CivilDate,
    left: number,
    width: number,
  ): View<Msg> | false {
    const selection = this.selection;
    if (!selection?.held || selection.date !== formatDate(day)) {
      return false;
    }
    const [first, last] = rangeOf(selection);
    const time = (quarter: number) => {
      const minutes = (quarter * TIME_STEP) % MINUTES_PER_DAY;
      const at = { hour: Math.floor(minutes / 60), minute: minutes % 60 };
      return formatTime(at, this.region);
    };
    // Nothing of it is hit, so that the hours under it are.
    const through = { pointerTransparent: true } as const;
    return (
      <Stack
        padding={{ left, top: first * QUARTER, right: 0, bottom: 0 }}
        horizontal="start"
        vertical="start"
        style={through}
      >
        <Stack
          padding={Insets.all(EVENT_PADDING)}
          horizontal="start"
          vertical="start"
          sizing={{
            width: width - EVENT_GAP,
            height: (last - first) * QUARTER - EVENT_GAP,
          }}
          style={{
            ...through,
            backgroundColor: SELECTION_BACKGROUND,
            cornerRadius: EVENT_RADIUS,
            clipsChildren: true,
          }}
        >
          <Label
            font={{ ...CHIP_FONT, weight: 600 }}
            color={EVENT_TEXT}
            style={through}
          >
            {`${time(first)} \u2013 ${time(last)}`}
          </Label>
        </Stack>
      </Stack>
    );
  }

  /** The minutes since the start of `day` of `instant`, within the
   * day. */
  private minuteOfDay(instant: number, day: CivilDate): number {
    const start = startOfDay(day, this.zone);
    return Math.min(Math.max((instant - start) / 60_000, 0), MINUTES_PER_DAY);
  }

  /** The timed events of `day`, each where its time is, side by side
   * where they overlap, in a column `width` wide at `left`. */
  private boxes(
    events: CalendarEvent[],
    day: CivilDate,
    left: number,
    width: number,
  ): View<Msg>[] {
    return layOut(
      events.map((event) => {
        const time = event.time as Extract<EventTime, { kind: "timed" }>;
        const top = this.minuteOfDay(time.start, day);
        return {
          event,
          top,
          bottom: Math.max(
            this.minuteOfDay(time.end, day),
            top + SHORTEST_EVENT_MINUTES,
          ),
        };
      }),
    ).map(({ item, lane, lanes }) => {
      const { event, top, bottom } = item;
      const laneWidth = width / lanes;
      const start = (event.time as { start: number }).start;
      return (
        <Stack
          padding={{
            left: left + lane * laneWidth,
            top: (top * HOUR_HEIGHT) / 60,
            right: 0,
            bottom: 0,
          }}
          horizontal="start"
          vertical="start"
          style={{ pointerTransparent: true }}
        >
          <Widget
            widget={
              new Tap<Msg>(
                { kind: "editEvent", id: event.id },
                { padding: Insets.all(EVENT_PADDING) },
              )
            }
            sizing={{
              width: Math.max(laneWidth - EVENT_GAP, NARROWEST_EVENT),
              height: Math.max(
                ((bottom - top) * HOUR_HEIGHT) / 60 - EVENT_GAP,
                LOWEST_EVENT,
              ),
            }}
            style={{
              backgroundColor: EVENT_BACKGROUND,
              cornerRadius: EVENT_RADIUS,
              clipsChildren: true,
            }}
          >
            <Column gap={EVENT_LINE_GAP} horizontal="start">
              <Label font={{ ...CHIP_FONT, weight: 600 }} color={EVENT_TEXT}>
                {event.title}
              </Label>
              <Label font={CHIP_FONT} color={EVENT_TEXT}>
                {formatTime(civilAt(start, this.zone).time, this.region)}
              </Label>
            </Column>
          </Widget>
        </Stack>
      );
    });
  }

  /** A red line at the time it is now on `day`, `width` wide at `left`. */
  private nowLine(day: CivilDate, left: number, width: number): View<Msg> {
    const top = (this.minuteOfDay(this.now(), day) * HOUR_HEIGHT) / 60;
    return (
      <Stack
        sizing={FILL_WIDTH}
        padding={{ left, top: top - NOW_DOT / 2, right: 0, bottom: 0 }}
        horizontal="start"
        vertical="start"
        style={{ pointerTransparent: true }}
      >
        <Row
          sizing={{ width, height: "fit" }}
          vertical="center"
          style={{ pointerTransparent: true }}
        >
          <Column
            sizing={{ width: NOW_DOT, height: NOW_DOT }}
            style={{ backgroundColor: RED, cornerRadius: NOW_DOT / 2 }}
          />
          <Column
            sizing={{ width: "fill", height: NOW_LINE }}
            style={{ backgroundColor: RED }}
          />
        </Row>
      </Stack>
    );
  }

  private sheet(draft: Draft): View<Msg> {
    const width = sheetWidth(this.viewport[0], EVENT_SHEET_WIDTH);
    const [start, end] = [civilOf(draft.start), civilOf(draft.end)];
    const day = (date: CivilDate) =>
      formatDay(date, this.region, {
        weekday: "short",
        month: "short",
        day: "numeric",
      });
    const when = (isEnd: boolean, at: { date: CivilDate; time: CivilTime }) => (
      <Column gap={WHEN_GAP} sizing={FILL_WIDTH} horizontal="start">
        <Label font={SMALL_FONT} color={SECONDARY}>
          {isEnd ? "Ends" : "Starts"}
        </Label>
        <Row gap={STEPPER_GAP} vertical="center">
          <Stepper
            text={day(at.date)}
            width={DAY_WIDTH}
            onPrevious={{ kind: "shiftDay", end: isEnd, days: -1 }}
            onNext={{ kind: "shiftDay", end: isEnd, days: 1 }}
          />
          {!draft.allDay && (
            <Stepper
              text={formatTime(at.time, this.region)}
              width={TIME_WIDTH}
              onPrevious={{
                kind: "shiftTime",
                end: isEnd,
                minutes: -TIME_STEP,
              }}
              onNext={{ kind: "shiftTime", end: isEnd, minutes: TIME_STEP }}
            />
          )}
        </Row>
      </Column>
    );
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
              <Button colors={BUTTON} onTap={{ kind: "cancel" }}>
                Cancel
              </Button>
              <Label
                font={SHEET_TITLE_FONT}
                color={TEXT}
                alignment={HorizontalAlignment.CENTER}
                sizing={FILL_WIDTH}
              >
                {draft.id === undefined ? "New Event" : "Edit Event"}
              </Label>
              <Button colors={BUTTON} onTap={{ kind: "save" }}>
                Save
              </Button>
            </Row>
            <TextField
              id={this.titleField}
              text={draft.title}
              placeholder="Title"
              font={SHEET_FIELD_FONT}
              color={TEXT}
              onChange={(text) => ({ kind: "title", text })}
              onSubmit={() => ({ kind: "save" })}
              sizing={FILL_WIDTH}
              style={{ backgroundColor: FIELD, cornerRadius: FIELD_RADIUS }}
            />
            <Widget
              widget={new Tap<Msg>({ kind: "allDay", on: !draft.allDay })}
              sizing={FILL_WIDTH}
            >
              <Row gap={SHEET_BUTTON_GAP} vertical="center" sizing={FILL_WIDTH}>
                <Label font={SHEET_SMALL_FONT} color={TEXT} sizing={FILL_WIDTH}>
                  All-day
                </Label>
                <Toggle
                  on={draft.allDay}
                  colors={TOGGLE}
                  onChange={(on) => ({ kind: "allDay", on })}
                />
              </Row>
            </Widget>
            {when(false, start)}
            {when(true, end)}
            {draft.error !== undefined && (
              <Label font={SMALL_FONT} color={RED}>
                {draft.error}
              </Label>
            )}
            {draft.id !== undefined && (
              <Button colors={DANGER} onTap={{ kind: "delete" }}>
                Delete Event
              </Button>
            )}
          </Column>
        </Widget>
      </Widget>
    );
  }
}

/** Puts each of `items` in a lane, side by side with those it overlaps:
 * `lanes` is how many lanes its group of overlapping items has. */
export function layOut<T extends { top: number; bottom: number }>(
  items: readonly T[],
): { item: T; lane: number; lanes: number }[] {
  const sorted = [...items].sort(
    (a, b) => a.top - b.top || b.bottom - a.bottom,
  );
  const placed: { item: T; lane: number; lanes: number }[] = [];
  let group: { item: T; lane: number; lanes: number }[] = [];
  let ends: number[] = [];
  let groupEnd = -Infinity;
  const close = () => {
    for (const entry of group) {
      entry.lanes = ends.length;
    }
    placed.push(...group);
    group = [];
    ends = [];
  };
  for (const item of sorted) {
    if (item.top >= groupEnd) {
      close();
    }
    let lane = ends.findIndex((end) => end <= item.top);
    if (lane < 0) {
      lane = ends.length;
      ends.push(item.bottom);
    } else {
      ends[lane] = item.bottom;
    }
    group.push({ item, lane, lanes: 1 });
    groupEnd = Math.max(groupEnd, item.bottom);
  }
  close();
  return placed;
}

/**
 * A day's hours, which lays out its children, its quarters of an hour,
 * in a column, and follows a press on them: it sends `pressHours` when
 * one goes down, `dragHours` when it moves to another quarter while the
 * scroll view above is held, and `releaseHours` or `cancelHours` when it
 * ends.
 *
 * Positions reach a widget through frames only, without the scroll
 * view's offset, so the quarter under the pointer is the child the
 * display found there. Over anything else, such as another day or an
 * event, it is worked out from the offsets the quarters found so far
 * allow, which, while the content is held, do not change.
 */
class HoursPad implements WidgetView<Msg> {
  date: DateString;
  private readonly column = new ColumnWidget();
  /** The quarter that each child's root layer is. */
  private quarters = new Map<LayerId, number>();
  private pointerId: number | undefined;
  /** The quarter last sent. */
  private quarter = 0;
  /** The least and the most the content can be scrolled by, as far as
   * the quarters found under the pointer say. */
  private offsets: [number, number] = [-Infinity, Infinity];

  constructor(date: DateString) {
    this.date = date;
  }

  measure(cx: LayoutCx, constraints: Constraints): Size {
    return this.column.measure(cx, constraints);
  }

  place(cx: LayoutCx, size: Size): void {
    this.column.place(cx, size);
    this.quarters = new Map(
      cx.children.map((child, index) => [cx.childLayer(child), index]),
    );
  }

  /** The quarter of the child that `layer` is in, if any. */
  private found(
    cx: EventCx<Msg>,
    layer: LayerId | undefined,
  ): number | undefined {
    for (let at = layer; at !== undefined; at = cx.ui.parent(at)) {
      const quarter = this.quarters.get(at);
      if (quarter !== undefined) {
        return quarter;
      }
    }
    return undefined;
  }

  /** The quarter under the pointer. */
  private quarterAt(cx: EventCx<Msg>, event: WidgetPointer): number {
    const { y } = event;
    const found = this.found(cx, event.layer);
    if (found !== undefined) {
      // The content is scrolled so that `y` is within the quarter.
      const [least, most] = this.offsets;
      const [from, to] = [found * QUARTER - y, (found + 1) * QUARTER - y];
      this.offsets =
        from >= most || to <= least
          ? [from, to]
          : [Math.max(least, from), Math.min(most, to)];
      return found;
    }
    const [least, most] = this.offsets;
    const quarter = Math.floor((y + (least + most) / 2) / QUARTER);
    return Math.min(Math.max(quarter, 0), QUARTERS - 1);
  }

  pointer(cx: EventCx<Msg>, event: WidgetPointer): Response {
    const { phase } = event;
    if (phase === "down") {
      const quarter = this.found(cx, event.layer);
      if (this.pointerId !== undefined || quarter === undefined) {
        return "ignored";
      }
      this.pointerId = event.pointerId;
      this.offsets = [-Infinity, Infinity];
      this.quarter = this.quarterAt(cx, event);
      cx.send({ kind: "pressHours", date: this.date, quarter });
      return "capture";
    }
    if (event.pointerId !== this.pointerId) {
      return "ignored";
    }
    if (phase === "move") {
      const quarter = this.quarterAt(cx, event);
      if (quarter !== this.quarter) {
        this.quarter = quarter;
        cx.send({ kind: "dragHours", quarter });
      }
    } else if (phase === "up") {
      cx.send({ kind: "releaseHours", quarter: this.quarterAt(cx, event) });
      this.pointerId = undefined;
    } else if (phase === "cancel") {
      cx.send({ kind: "cancelHours" });
      this.pointerId = undefined;
    }
    return "handled";
  }

  edit(borrowed: Borrowed<HoursPad>): HoursPadMut {
    return new HoursPadMut(borrowed);
  }

  makeWidget(): HoursPad {
    return new HoursPad(this.date);
  }

  reconcileWidget(_previous: HoursPad, widget: HoursPadMut): void {
    widget.follow(this);
  }
}

/** A day's hours borrowed from the tree, to change them. */
class HoursPadMut extends WidgetMut<HoursPad> {
  /** Takes the day of `view`. */
  follow(view: HoursPad): void {
    this.state.date = view.date;
  }
}
