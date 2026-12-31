// Clock's screen: four tabs, world clocks, alarms, the stopwatch, and
// the timer; an alert for each alarm and timer that goes off; and the
// question asked before an AI agent changes the clock.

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
  MINUTES_PER_DAY,
  civilAt,
  daysBetween,
} from "../../shared/src/dates.ts";
import {
  QuestionSheet,
  SHEET_GAP,
  SHEET_PADDING,
  SHEET_RADIUS,
  SHEET_SCRIM,
  SHEET_TITLE_FONT,
  sheetWidth,
} from "../../shared/src/question.tsx";
import { type Region, formatTime, regionOf } from "../../shared/src/region.ts";
import { Lines } from "../../shared/src/lines.tsx";
import { STEP, Stepper } from "../../shared/src/stepper.tsx";
import { Tap } from "../../shared/src/tap.ts";
import {
  ARROW_TOUCH_PADDING,
  PHONE_WIDTH,
  buttonPadding,
} from "../../shared/src/touch.ts";
import {
  type Alarm,
  type Clock,
  ClockError,
  MAX_TIMER_MS,
  MIN_TIMER_MS,
  type Ring,
  type WorldClock,
  cityOf,
  findTimeZones,
  formatCountdown,
  formatElapsed,
} from "./clock.ts";
import { CLOCK_SETTINGS, type ClockSettings } from "./settings.ts";

export type Tab = "world" | "alarms" | "stopwatch" | "timer";

export type Msg =
  | { readonly kind: "tab"; readonly tab: Tab }
  | { readonly kind: "search"; readonly text: string }
  | { readonly kind: "addZone"; readonly zone: string }
  | { readonly kind: "removeZone"; readonly id: string }
  | { readonly kind: "newAlarm" }
  | { readonly kind: "editAlarm"; readonly id: string }
  | { readonly kind: "enableAlarm"; readonly id: string; readonly on: boolean }
  | { readonly kind: "shiftAlarm"; readonly minutes: number }
  | { readonly kind: "alarmLabel"; readonly text: string }
  | { readonly kind: "alarmRepeats"; readonly on: boolean }
  | { readonly kind: "saveAlarm" }
  | { readonly kind: "deleteAlarm" }
  | { readonly kind: "cancel" }
  | { readonly kind: "startStop" }
  | { readonly kind: "lapReset" }
  | { readonly kind: "shiftTimer"; readonly ms: number }
  | { readonly kind: "presetTimer"; readonly ms: number }
  | { readonly kind: "startTimer" }
  | { readonly kind: "pauseResume" }
  | { readonly kind: "cancelTimer" }
  | { readonly kind: "stopRing"; readonly key: string }
  | { readonly kind: "snooze"; readonly key: string }
  | { readonly kind: "answer"; readonly yes: boolean }
  | { readonly kind: "ignore" }
  | { readonly kind: "changed" };

const { Button, Column, Label, Row, Scroll, Stack, TextField, Toggle, Widget } =
  views<Msg>();

const WHITE = hex(0xffffff);
const TEXT = hex(0x1c1c1e);
const SECONDARY = hex(0x8e8e93);
const SEPARATOR = hex(0xe5e5ea);
const ACCENT = hex(0xff9500);
const RED = hex(0xff3b30);
const GREEN = hex(0x34c759);
const FIELD = hex(0xf2f2f7);
const TOGGLE = { off: hex(0xe5e5ea), on: GREEN, knob: WHITE };
const SELECTED = { ...STEP, background: TEXT, text: WHITE };
const START = {
  background: hex(0xe3f8e8),
  pressedBackground: hex(0xc4efcf),
  text: hex(0x1f8a3d),
};
const STOP = { ...STEP, background: hex(0xffe5e3), text: RED };
const DANGER = { ...STEP, text: RED };

const TITLE_FONT: Font = { size: 28, weight: 700 };
const ROW_FONT: Font = { size: 16 };
const SMALL_FONT: Font = { size: 12 };
const ROW_TIME_FONT: Font = { size: 32, weight: 300 };
/** The figures of the stopwatch and the timer. */
const BIG_FONT: Font = { size: 64, weight: 300 };

// The measures here are in logical pixels, picked near those of iOS's
// Clock; nothing was measured for them unless a comment says so.

/** The figures of a world clock's time beside where the user is, and of
 * the alarm's time in its sheet. */
const HERE_TIME_FONT: Font = { size: 44, weight: 300 };
/** A world clock's city, and an alert's title. */
const CITY_FONT: Font = { size: 20 };
const ALERT_TITLE_FONT: Font = { size: 16, weight: 600 };
/** The text of the sheet's label field, 17, the body text of iOS's Human
 * Interface Guidelines; and of its switch. */
const SHEET_FIELD_FONT: Font = { size: 17 };
const SHEET_SMALL_FONT: Font = { size: 15 };

/** The space around the screen's content, and between its parts. */
const MARGIN = 16;
const GAP = 12;
/** The space between the tabs, and between the buttons of a row of
 * cities or of timers. */
const BUTTON_GAP = 6;
/** The space between the parts of a page, between a row's text and its
 * time or switch, and between the big controls of the stopwatch and the
 * timer. */
const PAGE_GAP = 10;
const ROW_GAP = 12;
const CONTROL_GAP = 16;
/** The space between a title and what is beside it, and between the
 * steppers of the timer stacked on a phone. */
const SMALL_GAP = 8;
/** The space between the two lines of a row or an alert. */
const LINE_GAP = 2;
/** The hairline between two rows. */
const SEPARATOR_HEIGHT = 1;
/** The space around a row's contents, and an alert's, and its corners. */
const ROW_PADDING = 10;
const ALERT_PADDING = 12;
const ALERT_RADIUS = 10;
/** The corners of a text field. */
const FIELD_RADIUS = 8;
/** How many of the time zones found are offered as buttons: picked, as
 * four fit one row on a tablet. */
const MAX_FOUND = 4;
/** The sheet is wider than a question, for the two steppers side by side
 * with their words. */
const ALARM_SHEET_WIDTH = 400;
/** The width of the steppers' values: "Hour" and "Minute" in the sheet,
 * and "59 min" in the timer, in the stepper's font. */
const HOUR_WIDTH = 50;
const MINUTE_WIDTH = 60;
const TIMER_VALUE_WIDTH = 80;

/** About how wide New Alarm is beside the notice, with the gap: its
 * text, about 85 on the web display, its padding, and 8. */
const NEW_ALARM_WIDTH = 125;

const FILL = { width: "fill", height: "fill" } as const;
const FILL_WIDTH = { width: "fill", height: "fit" } as const;

/** How often the screen follows the clock: every second, and ten times a
 * second while the stopwatch shows tenths, or four times a second while
 * the timer counts down, so that it does not seem to skip a second. */
const TICK_MS = 1_000;
const STOPWATCH_TICK_MS = 100;
const TIMER_TICK_MS = 250;
/** The most alerts shown at once: the latest. Picked, as three fill a
 * phone's screen. */
const MAX_ALERTS = 3;
/** How far a tap on a stepper moves an alarm, and the timer. */
const ALARM_STEP_MINUTES = 5;
const TIMER_STEPS = { hour: 3_600_000, minute: 60_000, second: 15_000 };
/** The timers a tap starts: common lengths, in minutes, picked; shown
 * in one row where the steppers fit side by side, and in two rows of
 * three, which fit a phone, where they do not. */
const TIMER_PRESETS = [1, 3, 5, 10, 15, 30];
/** The narrowest screen on which the timer's three steppers fit side by
 * side: each is two buttons of about 36 and a value of 80, with gaps,
 * about 170, and three with the margins come to about 540. */
const SIDE_BY_SIDE_WIDTH = 540;

/** What the screen says of when an alarm or the timer can go off: no
 * display can play a sound yet, and the app runs only while the user's
 * session is connected (until v1.0's sessions outlive a connection). */
export const RING_NOTICE =
  "Alarms and timers show an alert on this screen, without sound, and only while WireOS is open here.";

/** Each tab's title, and the shorter one a phone shows. */
const TABS: readonly { tab: Tab; title: string; short: string }[] = [
  { tab: "world", title: "World Clock", short: "World" },
  { tab: "alarms", title: "Alarms", short: "Alarms" },
  { tab: "stopwatch", title: "Stopwatch", short: "Stopwatch" },
  { tab: "timer", title: "Timer", short: "Timer" },
];
/** The tabs' padding on a phone: their short titles are about 220 wide
 * together on the web display, and with 12 at each side and the gaps
 * they fit the narrowest iPhone held upright, 375 wide less the
 * margins; 12 above and below makes them 44 high, as TOUCH_PADDING. */
const PHONE_TAB_PADDING = Insets.symmetric(12, 12);

/** An alarm as the sheet changes it: a new one has no ID. */
interface Draft {
  readonly id: string | undefined;
  /** The time of day, in minutes since midnight. */
  readonly minutes: number;
  readonly label: string;
  readonly repeats: boolean;
  readonly error: string | undefined;
}

/** An alert on the screen, until it is stopped or snoozed. */
interface Alert {
  readonly key: string;
  readonly ring: Ring;
}

/** A snoozed alarm, which rings again at `at`. */
interface Snooze {
  readonly label: string;
  readonly at: number;
}

export interface ClockAppOptions {
  readonly now?: () => number;
  readonly settings?: Settings<ClockSettings>;
  readonly questions?: Questions;
}

/** Clock's screen over `clock`. */
export class ClockApp implements App<Msg> {
  private readonly now: () => number;
  private region: Region = regionOf();
  readonly settings: Settings<ClockSettings>;
  readonly questions: Questions;
  private tab: Tab = "world";
  private search = "";
  private draft: Draft | undefined;
  private alerts: Alert[] = [];
  private snoozes: Snooze[] = [];
  private rung = 0;
  /** Until when alarms and the timer have been looked at. */
  private checked: number;
  /** The screen's width until the display says it: a tablet's, picked. */
  private width = 800;
  readonly searchField = FieldId.create();

  constructor(
    readonly clock: Clock,
    options: ClockAppOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.settings = options.settings ?? Settings.local(CLOCK_SETTINGS);
    this.questions = options.questions ?? new Questions();
    this.checked = this.now();
  }

  connect(send: (message: Msg) => void): void {
    this.clock.onChange(() => send({ kind: "changed" }));
    this.settings.onChange(() => send({ kind: "changed" }));
    this.questions.onChange(() => send({ kind: "changed" }));
  }

  /** Where the user is: the time zone alarms go off in. */
  get userRegion(): Region {
    return this.region;
  }

  capabilitiesChanged(capabilities: Capabilities): void {
    this.region = regionOf(capabilities.region);
  }

  viewportChanged(viewport: ViewportSize): void {
    this.width = viewport[0];
  }

  /** The padding of the buttons: larger on a phone, for a finger. */
  private get padding(): Insets | undefined {
    return buttonPadding(this.width);
  }

  private get arrowPadding(): Insets | undefined {
    return this.width < PHONE_WIDTH ? ARROW_TOUCH_PADDING : undefined;
  }

  tickInterval(): number {
    if (this.tab === "stopwatch" && this.clock.stopwatch().startedAt !== null) {
      return STOPWATCH_TICK_MS;
    }
    if (this.tab === "timer" && this.clock.timer().state === "running") {
      return TIMER_TICK_MS;
    }
    return TICK_MS;
  }

  /** Shows an alert for each alarm, snooze, and timer that went off
   * since the last tick. */
  tick(): void {
    const now = this.now();
    if (now <= this.checked) {
      return;
    }
    const rings = this.clock.rings(this.checked, now, this.region.timeZone);
    const woke = this.snoozes.filter((snooze) => snooze.at <= now);
    this.snoozes = this.snoozes.filter((snooze) => snooze.at > now);
    this.checked = now;
    const all: Ring[] = [
      ...rings,
      ...woke.map(({ label, at }) => ({
        kind: "alarm" as const,
        id: "snooze",
        label,
        at,
      })),
    ];
    this.alerts = [
      ...this.alerts,
      ...all.map((ring) => ({ key: String(++this.rung), ring })),
    ].slice(-MAX_ALERTS);
  }

  update(message: Msg, commands: Commands<Msg>): void {
    switch (message.kind) {
      case "tab":
        this.tab = message.tab;
        this.draft = undefined;
        break;
      case "search":
        this.search = message.text;
        break;
      case "addZone":
        this.attempt(() => this.clock.addWorldClock(message.zone));
        this.search = "";
        commands.focusField(this.searchField);
        break;
      case "removeZone":
        this.clock.removeWorldClock(message.id);
        break;
      case "newAlarm": {
        // A new alarm starts at the next whole hour.
        const { time } = civilAt(this.now(), this.region.timeZone);
        this.draft = {
          id: undefined,
          minutes: ((time.hour + 1) % 24) * 60,
          label: "",
          repeats: false,
          error: undefined,
        };
        break;
      }
      case "editAlarm": {
        const alarm = this.clock.alarm(message.id);
        this.draft = alarm && {
          id: alarm.id,
          minutes: alarm.hour * 60 + alarm.minute,
          label: alarm.label,
          repeats: alarm.repeats,
          error: undefined,
        };
        break;
      }
      case "enableAlarm":
        this.attempt(() =>
          this.clock.updateAlarm(message.id, { enabled: message.on }),
        );
        break;
      case "shiftAlarm":
        if (this.draft !== undefined) {
          const minutes =
            (this.draft.minutes + message.minutes + MINUTES_PER_DAY) %
            MINUTES_PER_DAY;
          this.draft = { ...this.draft, minutes, error: undefined };
        }
        break;
      case "alarmLabel":
        if (this.draft !== undefined) {
          this.draft = { ...this.draft, label: message.text, error: undefined };
        }
        break;
      case "alarmRepeats":
        if (this.draft !== undefined) {
          this.draft = { ...this.draft, repeats: message.on };
        }
        break;
      case "saveAlarm":
        this.saveAlarm();
        break;
      case "deleteAlarm":
        if (this.draft?.id !== undefined) {
          this.clock.deleteAlarm(this.draft.id);
        }
        this.draft = undefined;
        break;
      case "cancel":
        this.draft = undefined;
        break;
      case "startStop":
        if (this.clock.stopwatch().startedAt === null) {
          this.clock.startStopwatch();
        } else {
          this.clock.stopStopwatch();
        }
        break;
      case "lapReset":
        if (this.clock.stopwatch().startedAt === null) {
          this.clock.resetStopwatch();
        } else {
          this.clock.lap();
        }
        break;
      case "shiftTimer": {
        const length = this.clock.timer().durationMs + message.ms;
        if (length >= MIN_TIMER_MS && length <= MAX_TIMER_MS) {
          this.attempt(() => this.clock.setTimerDuration(length));
        }
        break;
      }
      case "presetTimer":
        this.attempt(() => this.clock.startTimer(message.ms));
        break;
      case "startTimer":
        this.attempt(() => this.clock.startTimer());
        break;
      case "pauseResume":
        if (this.clock.timer().state === "running") {
          this.clock.pauseTimer();
        } else {
          this.attempt(() => this.clock.resumeTimer());
        }
        break;
      case "cancelTimer":
        this.clock.cancelTimer();
        break;
      case "stopRing":
        this.alerts = this.alerts.filter((alert) => alert.key !== message.key);
        break;
      case "snooze": {
        const alert = this.alerts.find((one) => one.key === message.key);
        if (alert !== undefined) {
          const minutes = this.settings.get("snoozeMinutes");
          this.snoozes.push({
            label: alert.ring.label,
            at: this.now() + minutes * 60_000,
          });
        }
        this.alerts = this.alerts.filter((one) => one.key !== message.key);
        break;
      }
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

  /** Runs `change`, which the screen offers only when it can be made; a
   * refusal is logged. */
  private attempt(change: () => unknown): void {
    try {
      change();
    } catch (error) {
      if (!(error instanceof ClockError)) {
        throw error;
      }
      console.error(`clock: ${error.message}`);
    }
  }

  private saveAlarm(): void {
    const draft = this.draft;
    if (draft === undefined) {
      return;
    }
    const input = {
      hour: Math.floor(draft.minutes / 60),
      minute: draft.minutes % 60,
      label: draft.label.trim(),
      repeats: draft.repeats,
    };
    try {
      if (draft.id === undefined) {
        this.clock.createAlarm(input);
      } else {
        this.clock.updateAlarm(draft.id, { ...input, enabled: true });
      }
      this.draft = undefined;
    } catch (error) {
      if (!(error instanceof ClockError)) {
        throw error;
      }
      this.draft = { ...draft, error: error.message };
    }
  }

  view(): View<Msg> {
    const phone = this.width < PHONE_WIDTH;
    return (
      <Stack sizing={FILL} style={{ backgroundColor: WHITE }}>
        <Column sizing={FILL} gap={GAP} padding={Insets.all(MARGIN)}>
          <Label font={TITLE_FONT} color={ACCENT} sizing={FILL_WIDTH}>
            Clock
          </Label>
          <Row gap={BUTTON_GAP} sizing={FILL_WIDTH}>
            {TABS.map(({ tab, title, short }) => (
              <Button
                padding={phone ? PHONE_TAB_PADDING : undefined}
                colors={tab === this.tab ? SELECTED : STEP}
                onTap={{ kind: "tab", tab }}
              >
                {phone ? short : title}
              </Button>
            ))}
          </Row>
          {this.alerts.map((alert) => this.alert(alert))}
          {this.page()}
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

  private page(): View<Msg> {
    switch (this.tab) {
      case "world":
        return this.worldPage();
      case "alarms":
        return this.alarmsPage();
      case "stopwatch":
        return this.stopwatchPage();
      case "timer":
        return this.timerPage();
    }
  }

  /** RING_NOTICE, in as many lines as `width` needs. */
  private notice(width: number): View<Msg> {
    return (
      <Lines
        text={RING_NOTICE}
        width={width}
        font={SMALL_FONT}
        color={SECONDARY}
      />
    );
  }

  private alert(alert: Alert): View<Msg> {
    const { ring } = alert;
    const title = ring.kind === "timer" ? "Timer" : "Alarm";
    return (
      <Row
        gap={SMALL_GAP}
        vertical="center"
        sizing={FILL_WIDTH}
        padding={Insets.all(ALERT_PADDING)}
        style={{ backgroundColor: ACCENT, cornerRadius: ALERT_RADIUS }}
      >
        <Column gap={LINE_GAP} horizontal="start" sizing={FILL_WIDTH}>
          <Label font={SMALL_FONT} color={WHITE}>
            {title}
          </Label>
          <Label font={ALERT_TITLE_FONT} color={WHITE}>
            {ring.label === ""
              ? ring.kind === "timer"
                ? "Time's up"
                : formatTime(
                    civilAt(ring.at, this.region.timeZone).time,
                    this.region,
                  )
              : ring.label}
          </Label>
        </Column>
        {ring.kind === "alarm" && (
          <Button
            padding={this.padding}
            colors={STEP}
            onTap={{ kind: "snooze", key: alert.key }}
          >
            Snooze
          </Button>
        )}
        <Button
          padding={this.padding}
          colors={STEP}
          onTap={{ kind: "stopRing", key: alert.key }}
        >
          Stop
        </Button>
      </Row>
    );
  }

  /** The time now in `zone`, as the user's clock shows it, with the
   * seconds if the user set it. */
  private timeIn(zone: string): string {
    return new Intl.DateTimeFormat(this.region.locale, {
      timeZone: zone,
      hour: "numeric",
      minute: "2-digit",
      ...(this.settings.get("showSeconds") ? { second: "2-digit" } : {}),
      hourCycle: this.region.hour12 ? "h12" : "h23",
    }).format(this.now());
  }

  /** How `zone`'s day and hours differ from the user's: "Today, +8 hrs". */
  private differenceOf(zone: string): string {
    const now = this.now();
    const here = civilAt(now, this.region.timeZone);
    const there = civilAt(now, zone);
    const days = daysBetween(here.date, there.date);
    const day = days === 0 ? "Today" : days > 0 ? "Tomorrow" : "Yesterday";
    const minutes =
      days * MINUTES_PER_DAY +
      (there.time.hour * 60 + there.time.minute) -
      (here.time.hour * 60 + here.time.minute);
    if (minutes === 0) {
      return `${day}, same time`;
    }
    const hours = Math.abs(minutes) / 60;
    const shown = Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
    return `${day}, ${minutes > 0 ? "+" : "−"}${shown} ${hours === 1 ? "hr" : "hrs"}`;
  }

  private worldPage(): View<Msg> {
    const found = findTimeZones(this.search);
    const zone = this.region.timeZone;
    return (
      <Column gap={PAGE_GAP} sizing={FILL}>
        <Row gap={SMALL_GAP} vertical="end" sizing={FILL_WIDTH}>
          <Column gap={LINE_GAP} horizontal="start" sizing={FILL_WIDTH}>
            <Label font={SMALL_FONT} color={SECONDARY}>
              Here
            </Label>
            <Label font={ROW_FONT} color={TEXT}>
              {cityOf(zone)}
            </Label>
          </Column>
          <Label font={HERE_TIME_FONT} color={TEXT}>
            {this.timeIn(zone)}
          </Label>
        </Row>
        <TextField
          id={this.searchField}
          text={this.search}
          placeholder="Add a City"
          font={ROW_FONT}
          color={TEXT}
          onChange={(text) => ({ kind: "search", text })}
          onSubmit={() =>
            found[0] === undefined
              ? { kind: "ignore" }
              : { kind: "addZone", zone: found[0] }
          }
          sizing={FILL_WIDTH}
          style={{ backgroundColor: FIELD, cornerRadius: FIELD_RADIUS }}
        />
        {this.search.trim() !== "" &&
          (found.length === 0 ? (
            <Label font={SMALL_FONT} color={SECONDARY}>
              No time zone has that city
            </Label>
          ) : (
            <Row gap={BUTTON_GAP} sizing={FILL_WIDTH}>
              {found.slice(0, MAX_FOUND).map((zone) => (
                <Button
                  padding={this.padding}
                  colors={STEP}
                  onTap={{ kind: "addZone", zone }}
                >
                  {zone}
                </Button>
              ))}
            </Row>
          ))}
        {this.clock.worldClocks().length === 0 ? (
          <Label font={ROW_FONT} color={SECONDARY}>
            No World Clocks
          </Label>
        ) : (
          <Scroll sizing={FILL}>
            <Column
              sizing={FILL_WIDTH}
              gap={SEPARATOR_HEIGHT}
              style={{ backgroundColor: SEPARATOR }}
            >
              {this.clock.worldClocks().map((world) => this.worldRow(world))}
            </Column>
          </Scroll>
        )}
      </Column>
    );
  }

  private worldRow(world: WorldClock): View<Msg> {
    return (
      <Row
        sizing={FILL_WIDTH}
        gap={ROW_GAP}
        vertical="center"
        padding={Insets.all(ROW_PADDING)}
        style={{ backgroundColor: WHITE }}
      >
        <Column gap={LINE_GAP} horizontal="start" sizing={FILL_WIDTH}>
          <Label font={SMALL_FONT} color={SECONDARY}>
            {this.differenceOf(world.timeZone)}
          </Label>
          <Label font={CITY_FONT} color={TEXT}>
            {world.label}
          </Label>
        </Column>
        <Label font={ROW_TIME_FONT} color={TEXT}>
          {this.timeIn(world.timeZone)}
        </Label>
        <Button
          padding={this.padding}
          colors={DANGER}
          onTap={{ kind: "removeZone", id: world.id }}
        >
          Remove
        </Button>
      </Row>
    );
  }

  private alarmsPage(): View<Msg> {
    const alarms = this.clock.alarms();
    const newAlarm = (
      <Button padding={this.padding} colors={STEP} onTap={{ kind: "newAlarm" }}>
        New Alarm
      </Button>
    );
    // On a phone the notice needs the whole width, above the button.
    return (
      <Column gap={PAGE_GAP} sizing={FILL}>
        {this.width < PHONE_WIDTH ? (
          <Column gap={SMALL_GAP} horizontal="start" sizing={FILL_WIDTH}>
            {this.notice(this.width - 2 * MARGIN)}
            {newAlarm}
          </Column>
        ) : (
          <Row gap={SMALL_GAP} vertical="center" sizing={FILL_WIDTH}>
            {this.notice(this.width - 2 * MARGIN - NEW_ALARM_WIDTH)}
            {newAlarm}
          </Row>
        )}
        {alarms.length === 0 ? (
          <Label font={ROW_FONT} color={SECONDARY}>
            No Alarms
          </Label>
        ) : (
          <Scroll sizing={FILL}>
            <Column
              sizing={FILL_WIDTH}
              gap={SEPARATOR_HEIGHT}
              style={{ backgroundColor: SEPARATOR }}
            >
              {alarms.map((alarm) => this.alarmRow(alarm))}
            </Column>
          </Scroll>
        )}
      </Column>
    );
  }

  private alarmRow(alarm: Alarm): View<Msg> {
    const color = alarm.enabled ? TEXT : SECONDARY;
    const label = alarm.label === "" ? "Alarm" : alarm.label;
    return (
      <Row
        sizing={FILL_WIDTH}
        gap={ROW_GAP}
        vertical="center"
        padding={Insets.all(ROW_PADDING)}
        style={{ backgroundColor: WHITE }}
      >
        <Widget
          widget={new Tap<Msg>({ kind: "editAlarm", id: alarm.id })}
          sizing={FILL_WIDTH}
        >
          <Column gap={LINE_GAP} horizontal="start" sizing={FILL_WIDTH}>
            <Label font={ROW_TIME_FONT} color={color}>
              {formatTime(
                { hour: alarm.hour, minute: alarm.minute },
                this.region,
              )}
            </Label>
            <Label font={SMALL_FONT} color={SECONDARY}>
              {alarm.repeats ? `${label}, every day` : label}
            </Label>
          </Column>
        </Widget>
        <Toggle
          on={alarm.enabled}
          colors={TOGGLE}
          onChange={(on) => ({ kind: "enableAlarm", id: alarm.id, on })}
        />
      </Row>
    );
  }

  private stopwatchPage(): View<Msg> {
    const watch = this.clock.stopwatch();
    const running = watch.startedAt !== null;
    const laps = watch.laps.map((total, index) => ({
      number: index + 1,
      split: total - (watch.laps[index - 1] ?? 0),
    }));
    return (
      <Column gap={CONTROL_GAP} sizing={FILL} horizontal="center">
        <Label font={BIG_FONT} color={TEXT}>
          {formatElapsed(this.clock.elapsed())}
        </Label>
        <Row gap={CONTROL_GAP}>
          <Button
            padding={this.padding}
            colors={STEP}
            onTap={{ kind: "lapReset" }}
          >
            {running ? "Lap" : "Reset"}
          </Button>
          <Button
            padding={this.padding}
            colors={running ? STOP : START}
            onTap={{ kind: "startStop" }}
          >
            {running ? "Stop" : "Start"}
          </Button>
        </Row>
        <Scroll sizing={FILL}>
          <Column
            sizing={FILL_WIDTH}
            gap={SEPARATOR_HEIGHT}
            style={{ backgroundColor: SEPARATOR }}
          >
            {laps.reverse().map(({ number, split }) => (
              <Row
                sizing={FILL_WIDTH}
                padding={Insets.all(ROW_PADDING)}
                style={{ backgroundColor: WHITE }}
              >
                <Label font={ROW_FONT} color={TEXT} sizing={FILL_WIDTH}>
                  {`Lap ${number}`}
                </Label>
                <Label font={ROW_FONT} color={TEXT}>
                  {formatElapsed(split)}
                </Label>
              </Row>
            ))}
          </Column>
        </Scroll>
      </Column>
    );
  }

  private timerPage(): View<Msg> {
    const timer = this.clock.timer();
    const idle = timer.state === "idle";
    const wide = this.width >= SIDE_BY_SIDE_WIDTH;
    const steppers = [
      this.timerStepper("hr", TIMER_STEPS.hour),
      this.timerStepper("min", TIMER_STEPS.minute),
      this.timerStepper("sec", TIMER_STEPS.second),
    ];
    // Six presets fit one row on a wide screen, and two rows of three
    // on a phone.
    const presetRows = wide
      ? [TIMER_PRESETS]
      : [TIMER_PRESETS.slice(0, 3), TIMER_PRESETS.slice(3)];
    // The notice comes last, below the controls, so that Start fits on
    // a short screen.
    return (
      <Scroll sizing={FILL}>
        <Column gap={CONTROL_GAP} sizing={FILL_WIDTH} horizontal="center">
          <Label font={BIG_FONT} color={idle ? TEXT : ACCENT}>
            {formatCountdown(this.clock.remaining())}
          </Label>
          {timer.state !== "idle" && timer.label !== "" && (
            <Label font={ROW_FONT} color={SECONDARY}>
              {timer.label}
            </Label>
          )}
          {idle ? (
            <Column gap={GAP} horizontal="center">
              {wide ? (
                <Row gap={GAP}>{steppers}</Row>
              ) : (
                <Column gap={SMALL_GAP} horizontal="center">
                  {steppers}
                </Column>
              )}
              {presetRows.map((row) => (
                <Row gap={BUTTON_GAP}>
                  {row.map((minutes) => (
                    <Button
                      padding={this.padding}
                      colors={STEP}
                      onTap={{ kind: "presetTimer", ms: minutes * 60_000 }}
                    >
                      {`${minutes} min`}
                    </Button>
                  ))}
                </Row>
              ))}
              <Button
                padding={this.padding}
                colors={START}
                onTap={{ kind: "startTimer" }}
              >
                Start
              </Button>
            </Column>
          ) : (
            <Row gap={CONTROL_GAP}>
              <Button
                padding={this.padding}
                colors={STEP}
                onTap={{ kind: "cancelTimer" }}
              >
                Cancel
              </Button>
              <Button
                padding={this.padding}
                colors={timer.state === "running" ? STOP : START}
                onTap={{ kind: "pauseResume" }}
              >
                {timer.state === "running" ? "Pause" : "Resume"}
              </Button>
            </Row>
          )}
          {this.notice(this.width - 2 * MARGIN)}
        </Column>
      </Scroll>
    );
  }

  private timerStepper(unit: string, step: number): View<Msg> {
    const length = this.clock.timer().durationMs;
    const value =
      step === TIMER_STEPS.hour
        ? Math.floor(length / 3_600_000)
        : step === TIMER_STEPS.minute
          ? Math.floor((length % 3_600_000) / 60_000)
          : Math.floor((length % 60_000) / 1000);
    return (
      <Stepper
        padding={this.arrowPadding}
        text={`${value} ${unit}`}
        width={TIMER_VALUE_WIDTH}
        onPrevious={{ kind: "shiftTimer", ms: -step }}
        onNext={{ kind: "shiftTimer", ms: step }}
      />
    );
  }

  private sheet(draft: Draft): View<Msg> {
    const width = sheetWidth(this.width, ALARM_SHEET_WIDTH);
    const time = {
      hour: Math.floor(draft.minutes / 60),
      minute: draft.minutes % 60,
    };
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
          <Column gap={SHEET_GAP} sizing={FILL_WIDTH} horizontal="center">
            <Row gap={SMALL_GAP} vertical="center" sizing={FILL_WIDTH}>
              <Button
                padding={this.padding}
                colors={STEP}
                onTap={{ kind: "cancel" }}
              >
                Cancel
              </Button>
              <Label
                font={SHEET_TITLE_FONT}
                color={TEXT}
                alignment={HorizontalAlignment.CENTER}
                sizing={FILL_WIDTH}
              >
                {draft.id === undefined ? "New Alarm" : "Edit Alarm"}
              </Label>
              <Button
                padding={this.padding}
                colors={STEP}
                onTap={{ kind: "saveAlarm" }}
              >
                Save
              </Button>
            </Row>
            <Label font={HERE_TIME_FONT} color={TEXT}>
              {formatTime(time, this.region)}
            </Label>
            <Row gap={CONTROL_GAP}>
              <Stepper
                padding={this.arrowPadding}
                text="Hour"
                width={HOUR_WIDTH}
                onPrevious={{ kind: "shiftAlarm", minutes: -60 }}
                onNext={{ kind: "shiftAlarm", minutes: 60 }}
              />
              <Stepper
                padding={this.arrowPadding}
                text="Minute"
                width={MINUTE_WIDTH}
                onPrevious={{
                  kind: "shiftAlarm",
                  minutes: -ALARM_STEP_MINUTES,
                }}
                onNext={{ kind: "shiftAlarm", minutes: ALARM_STEP_MINUTES }}
              />
            </Row>
            <TextField
              text={draft.label}
              placeholder="Label"
              font={SHEET_FIELD_FONT}
              color={TEXT}
              onChange={(text) => ({ kind: "alarmLabel", text })}
              onSubmit={() => ({ kind: "saveAlarm" })}
              sizing={FILL_WIDTH}
              style={{ backgroundColor: FIELD, cornerRadius: FIELD_RADIUS }}
            />
            <Widget
              widget={
                new Tap<Msg>({ kind: "alarmRepeats", on: !draft.repeats })
              }
              sizing={FILL_WIDTH}
            >
              <Row gap={SMALL_GAP} vertical="center" sizing={FILL_WIDTH}>
                <Label font={SHEET_SMALL_FONT} color={TEXT} sizing={FILL_WIDTH}>
                  Every Day
                </Label>
                <Toggle
                  on={draft.repeats}
                  colors={TOGGLE}
                  onChange={(on) => ({ kind: "alarmRepeats", on })}
                />
              </Row>
            </Widget>
            {draft.error !== undefined && (
              <Label font={SMALL_FONT} color={RED}>
                {draft.error}
              </Label>
            )}
            {draft.id !== undefined && (
              <Button
                padding={this.padding}
                colors={DANGER}
                onTap={{ kind: "deleteAlarm" }}
              >
                Delete Alarm
              </Button>
            )}
          </Column>
        </Widget>
      </Widget>
    );
  }
}
