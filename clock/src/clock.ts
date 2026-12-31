// Clock's world clocks, alarms, timer, and stopwatch, apart from how
// they are shown: no viewwire here. Every operation takes and returns
// plain values that JSON can carry, so that an MCP server can offer
// them as they are. All are kept in memory, until users have storage of
// their own.

import {
  type CivilDate,
  addDays,
  civilAt,
  instantOf,
  isTimeZone,
} from "../../shared/src/dates.ts";

/** A time zone shown on the list of world clocks. */
export interface WorldClock {
  /** A UUID, which never changes. */
  readonly id: string;
  /** An IANA time zone, such as Asia/Taipei. */
  readonly timeZone: string;
  /** What the list calls it, by default the city of its time zone. */
  readonly label: string;
}

/** An alarm, which goes off at a time of day on the user's clock,
 * wherever the user is when it comes. */
export interface Alarm {
  readonly id: string;
  readonly hour: number;
  readonly minute: number;
  readonly label: string;
  /** Whether it goes off at all. A one-time alarm turns itself off when
   * it has gone off. */
  readonly enabled: boolean;
  /** Whether it goes off every day, or once. */
  readonly repeats: boolean;
}

export interface NewAlarm {
  readonly hour: number;
  readonly minute: number;
  readonly label?: string;
  readonly enabled?: boolean;
  readonly repeats?: boolean;
}

export type AlarmPatch = Partial<NewAlarm>;

/** The countdown timer: one, as in a kitchen. */
export type Timer =
  | { readonly state: "idle"; readonly durationMs: number }
  | {
      readonly state: "running";
      readonly durationMs: number;
      /** When it ends, in milliseconds since the Unix epoch. */
      readonly endsAt: number;
      readonly label: string;
    }
  | {
      readonly state: "paused";
      readonly durationMs: number;
      readonly remainingMs: number;
      readonly label: string;
    };

/** The stopwatch: the time it ran before it was last started, and when
 * that was, if it runs; and the laps, as the total at each. */
export interface Stopwatch {
  readonly startedAt: number | null;
  readonly elapsedMs: number;
  readonly laps: readonly number[];
}

/** Something that went off: an alarm, or the timer at its end. */
export interface Ring {
  readonly kind: "alarm" | "timer";
  /** The alarm's ID, or "timer". */
  readonly id: string;
  readonly label: string;
  readonly at: number;
}

export class ClockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClockError";
  }
}

/** The most world clocks and alarms, so that a list stays one that a
 * person reads: picked, as iOS's Clock has no limit a user meets. */
export const MAX_WORLD_CLOCKS = 32;
export const MAX_ALARMS = 64;
export const MAX_LABEL_LENGTH = 100;
/** The longest timer: 99 hours, 59 minutes, and 59 seconds, which two
 * digits of hours show, as on a kitchen timer. */
export const MAX_TIMER_MS = ((99 * 60 + 59) * 60 + 59) * 1000;
/** The shortest timer: a second, the least the countdown shows. */
export const MIN_TIMER_MS = 1000;
/** The most laps the stopwatch keeps: picked, so that a result of the
 * tools stays small. */
export const MAX_LAPS = 100;
/** The length of a timer that was never set: 5 minutes, picked as a
 * common one. */
export const DEFAULT_TIMER_MS = 5 * 60 * 1000;
/** How many days after today an alarm's next ring is looked for: today's
 * time may be past, and tomorrow's skipped by a change of the clock, so
 * the day after is the latest it can be. */
const DAYS_AHEAD = 2;

/** The city of `zone`, as the list calls it: its last part, with spaces
 * for underscores, such as "New York" of America/New_York. */
export function cityOf(zone: string): string {
  const city = zone.split("/").pop() ?? zone;
  return city.replaceAll("_", " ");
}

/** Every time zone the runtime knows with a city, for finding one by
 * the name of its city. */
function knownZones(): string[] {
  const intl = Intl as unknown as {
    supportedValuesOf?: (key: string) => string[];
  };
  return (intl.supportedValuesOf?.("timeZone") ?? []).filter((zone) =>
    zone.includes("/"),
  );
}

/** How many time zones a search finds when the caller does not say:
 * picked, more than the screen offers and few enough for a tool's
 * result. */
const FIND_LIMIT = 8;
/** The longest name of a place searched for: picked, longer than any
 * IANA time zone's ID, the longest of which, such as
 * America/Argentina/ComodRivadavia, are 32 characters. */
export const MAX_PLACE_LENGTH = 64;

/** The time zones whose ID or city holds `text`, ignoring case and
 * spaces, those whose city starts with it first; an exact ID first of
 * all. */
export function findTimeZones(text: string, limit = FIND_LIMIT): string[] {
  const query = text.trim().toLowerCase().replaceAll(" ", "_");
  if (query === "") {
    return [];
  }
  const zones = knownZones();
  const exact = zones.find((zone) => zone.toLowerCase() === query);
  const city = (zone: string) => (zone.split("/").pop() ?? "").toLowerCase();
  const starting = zones.filter(
    (zone) => zone !== exact && city(zone).startsWith(query),
  );
  const holding = zones.filter(
    (zone) =>
      zone !== exact &&
      !city(zone).startsWith(query) &&
      zone.toLowerCase().includes(query),
  );
  return [...(exact === undefined ? [] : [exact]), ...starting, ...holding]
    .filter((zone, index, all) => all.indexOf(zone) === index)
    .slice(0, limit);
}

export interface ClockOptions {
  readonly now?: () => number;
  readonly newId?: () => string;
}

/** The world clocks, alarms, timer, and stopwatch, in memory. */
export class Clock {
  private readonly now: () => number;
  private readonly newId: () => string;
  private clocks: WorldClock[] = [];
  private alarmList: Alarm[] = [];
  private timerState: Timer = { state: "idle", durationMs: DEFAULT_TIMER_MS };
  private watch: Stopwatch = { startedAt: null, elapsedMs: 0, laps: [] };
  private readonly listeners: (() => void)[] = [];

  constructor(options: ClockOptions = {}) {
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? (() => crypto.randomUUID());
  }

  /** Calls `listener` after every change. */
  onChange(listener: () => void): void {
    this.listeners.push(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  // World clocks.

  worldClocks(): readonly WorldClock[] {
    return this.clocks;
  }

  /** Adds `timeZone`, called `label` or by its city. */
  addWorldClock(timeZone: string, label?: string): WorldClock {
    if (!isTimeZone(timeZone)) {
      throw new ClockError(`${timeZone} is not a time zone`);
    }
    if (this.clocks.some((clock) => clock.timeZone === timeZone)) {
      throw new ClockError(`${timeZone} is on the list already`);
    }
    if (this.clocks.length >= MAX_WORLD_CLOCKS) {
      throw new ClockError(`at most ${MAX_WORLD_CLOCKS} world clocks`);
    }
    const clock = {
      id: this.newId(),
      timeZone,
      label: checkedLabel(label ?? cityOf(timeZone)),
    };
    this.clocks = [...this.clocks, clock];
    this.changed();
    return clock;
  }

  removeWorldClock(id: string): boolean {
    const before = this.clocks.length;
    this.clocks = this.clocks.filter((clock) => clock.id !== id);
    if (this.clocks.length === before) {
      return false;
    }
    this.changed();
    return true;
  }

  // Alarms.

  /** The alarms, by their time of day. */
  alarms(): readonly Alarm[] {
    return [...this.alarmList].sort(
      (a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute),
    );
  }

  alarm(id: string): Alarm | undefined {
    return this.alarmList.find((alarm) => alarm.id === id);
  }

  /** Throws if `input` is not an alarm that can be made. */
  validateAlarm(input: NewAlarm): void {
    checkedTime(input.hour, input.minute);
    checkedLabel(input.label ?? "");
  }

  createAlarm(input: NewAlarm): Alarm {
    this.validateAlarm(input);
    if (this.alarmList.length >= MAX_ALARMS) {
      throw new ClockError(`at most ${MAX_ALARMS} alarms`);
    }
    const alarm: Alarm = {
      id: this.newId(),
      hour: input.hour,
      minute: input.minute,
      label: input.label ?? "",
      enabled: input.enabled ?? true,
      repeats: input.repeats ?? false,
    };
    this.alarmList = [...this.alarmList, alarm];
    this.changed();
    return alarm;
  }

  /** The alarm `id` with `patch`, unchanged in the list. */
  patchedAlarm(id: string, patch: AlarmPatch): Alarm {
    const alarm = this.alarm(id);
    if (alarm === undefined) {
      throw new ClockError(`there is no alarm ${id}`);
    }
    const changed = { ...alarm, ...definedOf(patch) };
    this.validateAlarm(changed);
    return changed;
  }

  updateAlarm(id: string, patch: AlarmPatch): Alarm {
    const changed = this.patchedAlarm(id, patch);
    this.alarmList = this.alarmList.map((alarm) =>
      alarm.id === id ? changed : alarm,
    );
    this.changed();
    return changed;
  }

  deleteAlarm(id: string): boolean {
    const before = this.alarmList.length;
    this.alarmList = this.alarmList.filter((alarm) => alarm.id !== id);
    if (this.alarmList.length === before) {
      return false;
    }
    this.changed();
    return true;
  }

  /** When the alarm `id` next goes off after `after`, on the clock of
   * `zone`, or null if it is off. */
  nextRing(alarm: Alarm, after: number, zone: string): number | null {
    if (!alarm.enabled) {
      return null;
    }
    const today = civilAt(after, zone).date;
    // Today's time may be past, or skipped by a change of the clock:
    // the next of the following two days is it.
    for (let days = 0; days <= DAYS_AHEAD; days++) {
      const date: CivilDate = addDays(today, days);
      const at = instantOf(
        date,
        { hour: alarm.hour, minute: alarm.minute },
        zone,
      );
      if (at > after) {
        return at;
      }
    }
    return null;
  }

  // The timer.

  timer(): Timer {
    return this.timerState;
  }

  /** What is left of the timer, in milliseconds. */
  remaining(): number {
    const timer = this.timerState;
    switch (timer.state) {
      case "idle":
        return timer.durationMs;
      case "running":
        return Math.max(0, timer.endsAt - this.now());
      case "paused":
        return timer.remainingMs;
    }
  }

  /** Sets the length of a timer that is not running. */
  setTimerDuration(durationMs: number): Timer {
    checkedDuration(durationMs);
    if (this.timerState.state !== "idle") {
      throw new ClockError("the timer is running: cancel it first");
    }
    this.timerState = { state: "idle", durationMs };
    this.changed();
    return this.timerState;
  }

  /** Starts the timer for `durationMs`, or for the length it was set to,
   * in place of one that runs. */
  startTimer(durationMs?: number, label = ""): Timer {
    const length = durationMs ?? this.timerState.durationMs;
    checkedDuration(length);
    this.timerState = {
      state: "running",
      durationMs: length,
      endsAt: this.now() + length,
      label: checkedLabel(label),
    };
    this.changed();
    return this.timerState;
  }

  pauseTimer(): Timer {
    const timer = this.timerState;
    if (timer.state !== "running") {
      throw new ClockError("the timer is not running");
    }
    this.timerState = {
      state: "paused",
      durationMs: timer.durationMs,
      remainingMs: this.remaining(),
      label: timer.label,
    };
    this.changed();
    return this.timerState;
  }

  resumeTimer(): Timer {
    const timer = this.timerState;
    if (timer.state !== "paused") {
      throw new ClockError("the timer is not paused");
    }
    this.timerState = {
      state: "running",
      durationMs: timer.durationMs,
      endsAt: this.now() + timer.remainingMs,
      label: timer.label,
    };
    this.changed();
    return this.timerState;
  }

  cancelTimer(): Timer {
    this.timerState = {
      state: "idle",
      durationMs: this.timerState.durationMs,
    };
    this.changed();
    return this.timerState;
  }

  // The stopwatch.

  stopwatch(): Stopwatch {
    return this.watch;
  }

  /** The time the stopwatch shows, in milliseconds. */
  elapsed(): number {
    const { startedAt, elapsedMs } = this.watch;
    return startedAt === null
      ? elapsedMs
      : elapsedMs + Math.max(0, this.now() - startedAt);
  }

  startStopwatch(): void {
    if (this.watch.startedAt === null) {
      this.watch = { ...this.watch, startedAt: this.now() };
      this.changed();
    }
  }

  stopStopwatch(): void {
    if (this.watch.startedAt !== null) {
      this.watch = {
        ...this.watch,
        elapsedMs: this.elapsed(),
        startedAt: null,
      };
      this.changed();
    }
  }

  /** Records a lap while the stopwatch runs; the oldest go past
   * `MAX_LAPS`. */
  lap(): void {
    if (this.watch.startedAt !== null) {
      const laps = [...this.watch.laps, this.elapsed()].slice(-MAX_LAPS);
      this.watch = { ...this.watch, laps };
      this.changed();
    }
  }

  resetStopwatch(): void {
    this.watch = { startedAt: null, elapsedMs: 0, laps: [] };
    this.changed();
  }

  // What goes off.

  /** What went off after `since` up to `now`, on the clock of `zone`: the
   * alarms, of which those that ring once turn off, and the timer, which
   * goes back to its length. */
  rings(since: number, now: number, zone: string): Ring[] {
    const rung: Ring[] = [];
    let changed = false;
    for (const alarm of this.alarmList) {
      const at = this.nextRing(alarm, since, zone);
      if (at !== null && at <= now) {
        rung.push({ kind: "alarm", id: alarm.id, label: alarm.label, at });
        if (!alarm.repeats) {
          this.alarmList = this.alarmList.map((one) =>
            one.id === alarm.id ? { ...one, enabled: false } : one,
          );
          changed = true;
        }
      }
    }
    const timer = this.timerState;
    if (timer.state === "running" && timer.endsAt <= now) {
      rung.push({
        kind: "timer",
        id: "timer",
        label: timer.label,
        at: timer.endsAt,
      });
      this.timerState = { state: "idle", durationMs: timer.durationMs };
      changed = true;
    }
    if (changed) {
      this.changed();
    }
    return rung.sort((a, b) => a.at - b.at);
  }
}

function checkedLabel(label: string): string {
  if (label.length > MAX_LABEL_LENGTH) {
    throw new ClockError(`a label is at most ${MAX_LABEL_LENGTH} characters`);
  }
  if (/[\p{Cc}\u2028\u2029]/u.test(label)) {
    throw new ClockError("a label is one line");
  }
  return label;
}

function checkedTime(hour: number, minute: number): void {
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    throw new ClockError("an alarm's time is an hour 0-23 and a minute 0-59");
  }
}

function checkedDuration(ms: number): void {
  if (!Number.isFinite(ms) || ms < MIN_TIMER_MS || ms > MAX_TIMER_MS) {
    throw new ClockError(
      `a timer is from 1 second to ${MAX_TIMER_MS / 3_600_000} hours`,
    );
  }
}

/** `patch` without the keys it leaves undefined. */
function definedOf<T extends object>(patch: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

/** `ms` as a timer shows it: H:MM:SS, or M:SS under an hour, rounded
 * up to the second, so that 0:00 is shown only at the end. */
export function formatCountdown(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const ss = String(seconds).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${ss}`
    : `${minutes}:${ss}`;
}

/** `ms` as the stopwatch shows it: MM:SS.t, with hours in front once
 * there are any, rounded down to the tenth. */
export function formatElapsed(ms: number): string {
  const tenths = Math.floor(Math.max(0, ms) / 100);
  const hours = Math.floor(tenths / 36_000);
  const minutes = Math.floor((tenths % 36_000) / 600);
  const seconds = Math.floor((tenths % 600) / 10);
  const rest = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${tenths % 10}`;
  return hours > 0 ? `${hours}:${rest}` : rest;
}
