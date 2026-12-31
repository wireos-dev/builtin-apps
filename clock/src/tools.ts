// Clock's operations as MCP tools, for an AI agent that reaches the
// clock through the system (WireOS's design decision 30). The arguments
// are checked against each tool's schema before its handler runs, and
// again by the clock itself. A tool that changes the clock asks the
// user first, once its arguments are found valid.

import { McpServer, type ObjectSchema, ToolError } from "wireos/mcp";
import type { Confirm, Question } from "../../shared/src/confirm.ts";
import { type Region, formatTime, regionOf } from "../../shared/src/region.ts";
import {
  type Alarm,
  type AlarmPatch,
  type Clock,
  ClockError,
  MAX_LABEL_LENGTH,
  MAX_PLACE_LENGTH,
  MAX_TIMER_MS,
  type Timer,
  type WorldClock,
  cityOf,
  findTimeZones,
  formatCountdown,
} from "./clock.ts";

/** Runs `operation`, reporting the clock's refusals to the agent. */
function reported<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof ClockError) {
      throw new ToolError(error.message);
    }
    throw error;
  }
}

const ID = {
  type: "string",
  format: "uuid",
  description: "The alarm's ID.",
} as const;
const LABEL = { type: "string", maxLength: MAX_LABEL_LENGTH } as const;
const HOUR = { type: "integer", minimum: 0, maximum: 23 } as const;
const MINUTE = { type: "integer", minimum: 0, maximum: 59 } as const;
const SECONDS = {
  type: "integer",
  minimum: 1,
  maximum: MAX_TIMER_MS / 1000,
  description: "How long the timer runs, in seconds.",
} as const;

const TIMER_OUT: ObjectSchema = {
  type: "object",
  properties: {
    state: { type: "string", enum: ["idle", "running", "paused"] },
    durationSeconds: { type: "number" },
    remainingSeconds: { type: "number" },
    endsAt: { type: "string", format: "date-time" },
    label: { type: "string" },
  },
  required: ["state", "durationSeconds", "remainingSeconds"],
};

/** What the clock's tools need beyond the clock. */
export interface ClockToolsOptions {
  /** Asks the user before a change; without it, changes are made at
   * once. */
  readonly confirm?: Confirm;
  /** Where the user is: the time zone alarms go off in, and how a
   * question writes a time. */
  readonly region?: () => Region;
  readonly now?: () => number;
}

/** An MCP server with the clock's tools. */
export function clockTools(
  clock: Clock,
  version: string,
  options: ClockToolsOptions = {},
): McpServer {
  const region = options.region ?? (() => regionOf());
  const now = options.now ?? Date.now;
  const confirmed = async (question: Question, what: string) => {
    if (options.confirm !== undefined && !(await options.confirm(question))) {
      throw new ToolError(`The user declined: ${what}`);
    }
  };
  const timeOf = (alarm: { hour: number; minute: number }) =>
    formatTime({ hour: alarm.hour, minute: alarm.minute }, region());
  const alarmLines = (alarm: Alarm | Omit<Alarm, "id">) => [
    alarm.label === "" ? "Alarm" : alarm.label,
    `${timeOf(alarm)}${alarm.repeats ? ", every day" : ""}`,
  ];
  const shownAlarm = (alarm: Alarm) => {
    const next = clock.nextRing(alarm, now(), region().timeZone);
    return {
      ...alarm,
      ...(next === null ? {} : { nextRing: new Date(next).toISOString() }),
    };
  };
  const shownTimer = (timer: Timer) => ({
    state: timer.state,
    durationSeconds: timer.durationMs / 1000,
    remainingSeconds: Math.ceil(clock.remaining() / 1000),
    ...(timer.state === "running"
      ? { endsAt: new Date(timer.endsAt).toISOString() }
      : {}),
    ...(timer.state === "idle" ? {} : { label: timer.label }),
  });
  const shownClock = (world: WorldClock) => ({
    ...world,
    now: new Intl.DateTimeFormat("en-CA", {
      timeZone: world.timeZone,
      dateStyle: "short",
      timeStyle: "short",
      hourCycle: "h23",
    }).format(now()),
  });
  return new McpServer({
    name: "clock",
    version,
    instructions:
      "The user's world clocks, alarms, countdown timer, and stopwatch. Alarms go off at a time of day in the user's time zone, and, like the timer, only while the user's session is connected.",
  })
    .tool(
      {
        name: "list_world_clocks",
        title: "List world clocks",
        description:
          "The time zones on the user's list of world clocks, each with its local date and time now.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
      },
      () => ({ clocks: clock.worldClocks().map(shownClock) }),
    )
    .tool(
      {
        name: "add_world_clock",
        title: "Add a world clock",
        description:
          "Adds a time zone to the list of world clocks: an IANA time zone, such as Europe/Paris, or the name of a city that has one, such as Paris.",
        inputSchema: {
          type: "object",
          properties: {
            place: {
              type: "string",
              minLength: 1,
              maxLength: MAX_PLACE_LENGTH,
            },
            label: LABEL,
          },
          required: ["place"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
        asksUser: true,
      },
      async (args) => {
        const { place, label } = args as { place: string; label?: string };
        const zone = findTimeZones(place, 1)[0];
        if (zone === undefined) {
          throw new ToolError(
            `no time zone is called ${JSON.stringify(place)}: give an IANA time zone, such as Europe/Paris`,
          );
        }
        const name = label ?? cityOf(zone);
        await confirmed(
          {
            title: "Add this world clock?",
            details: [name, zone],
            confirm: "Add",
            destructive: false,
          },
          `add the world clock ${zone}`,
        );
        return shownClock(reported(() => clock.addWorldClock(zone, label)));
      },
    )
    .tool(
      {
        name: "remove_world_clock",
        title: "Remove a world clock",
        description: "Removes a time zone from the list of world clocks.",
        inputSchema: {
          type: "object",
          properties: {
            id: { ...ID, description: "The world clock's ID." },
          },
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
        const found = clock.worldClocks().find((one) => one.id === id);
        if (found === undefined) {
          throw new ToolError(`there is no world clock ${id}`);
        }
        await confirmed(
          {
            title: "Remove this world clock?",
            details: [found.label, found.timeZone],
            confirm: "Remove",
            destructive: true,
          },
          `remove the world clock ${found.timeZone}`,
        );
        clock.removeWorldClock(id);
        return { removed: id };
      },
    )
    .tool(
      {
        name: "list_alarms",
        title: "List alarms",
        description:
          "The alarms, by their time of day, each with when it next goes off if it is on.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
      },
      () => ({ alarms: clock.alarms().map(shownAlarm) }),
    )
    .tool(
      {
        name: "create_alarm",
        title: "Create an alarm",
        description:
          "Makes an alarm at a time of day, on the user's clock, once or every day.",
        inputSchema: {
          type: "object",
          properties: {
            hour: HOUR,
            minute: MINUTE,
            label: LABEL,
            repeats: {
              type: "boolean",
              description: "Whether it goes off every day; once if false.",
            },
          },
          required: ["hour", "minute"],
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
        asksUser: true,
      },
      async (args) => {
        const input = args as {
          hour: number;
          minute: number;
          label?: string;
          repeats?: boolean;
        };
        reported(() => clock.validateAlarm(input));
        await confirmed(
          {
            title: "Add this alarm?",
            details: alarmLines({
              label: input.label ?? "",
              hour: input.hour,
              minute: input.minute,
              enabled: true,
              repeats: input.repeats ?? false,
            }),
            confirm: "Add",
            destructive: false,
          },
          `add an alarm at ${timeOf(input)}`,
        );
        return shownAlarm(reported(() => clock.createAlarm(input)));
      },
    )
    .tool(
      {
        name: "update_alarm",
        title: "Change an alarm",
        description:
          "Changes an alarm's time, label, whether it is on, or whether it repeats: what is left out stays.",
        inputSchema: {
          type: "object",
          properties: {
            id: ID,
            hour: HOUR,
            minute: MINUTE,
            label: LABEL,
            enabled: { type: "boolean" },
            repeats: { type: "boolean" },
          },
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
        const { id, ...patch } = args as { id: string } & AlarmPatch;
        const changed = reported(() => clock.patchedAlarm(id, patch));
        const alarm = clock.alarm(id) ?? changed;
        const was = alarmLines(alarm);
        const will = alarmLines(changed);
        await confirmed(
          {
            title: "Change this alarm?",
            details: [
              was[0] === will[0] ? will[0] : `${was[0]} → ${will[0]}`,
              was[1] === will[1] ? will[1] : `${was[1]} → ${will[1]}`,
              ...(alarm.enabled === changed.enabled
                ? []
                : [changed.enabled ? "On" : "Off"]),
            ].filter((line): line is string => line !== undefined),
            confirm: "Save",
            destructive: false,
          },
          `change the alarm at ${timeOf(alarm)}`,
        );
        return shownAlarm(reported(() => clock.updateAlarm(id, patch)));
      },
    )
    .tool(
      {
        name: "delete_alarm",
        title: "Delete an alarm",
        description: "Deletes an alarm.",
        inputSchema: {
          type: "object",
          properties: { id: ID },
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
        const alarm = clock.alarm(id);
        if (alarm === undefined) {
          throw new ToolError(`there is no alarm ${id}`);
        }
        await confirmed(
          {
            title: "Delete this alarm?",
            details: alarmLines(alarm),
            confirm: "Delete",
            destructive: true,
          },
          `delete the alarm at ${timeOf(alarm)}`,
        );
        clock.deleteAlarm(id);
        return { deleted: id };
      },
    )
    .tool(
      {
        name: "get_timer",
        title: "Get the timer",
        description: "The countdown timer: whether it runs, and what is left.",
        inputSchema: { type: "object", properties: {} },
        outputSchema: TIMER_OUT,
        annotations: { readOnlyHint: true },
      },
      () => shownTimer(clock.timer()),
    )
    .tool(
      {
        name: "start_timer",
        title: "Start the timer",
        description:
          "Starts the countdown timer for a number of seconds, in place of one that runs. An alert shows when it ends.",
        inputSchema: {
          type: "object",
          properties: { seconds: SECONDS, label: LABEL },
          required: ["seconds"],
        },
        outputSchema: TIMER_OUT,
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
        asksUser: true,
      },
      async (args) => {
        const { seconds, label } = args as { seconds: number; label?: string };
        const running = clock.timer().state !== "idle";
        await confirmed(
          {
            title: running ? "Start a new timer?" : "Start the timer?",
            details: [
              ...(label === undefined || label === "" ? [] : [label]),
              formatCountdown(seconds * 1000),
              ...(running
                ? [`In place of ${formatCountdown(clock.remaining())} left`]
                : []),
            ],
            confirm: "Start",
            destructive: running,
          },
          `start a timer of ${seconds} seconds`,
        );
        return shownTimer(
          reported(() => clock.startTimer(seconds * 1000, label ?? "")),
        );
      },
    )
    .tool(
      {
        name: "cancel_timer",
        title: "Cancel the timer",
        description: "Stops the countdown timer, running or paused.",
        inputSchema: { type: "object", properties: {} },
        outputSchema: TIMER_OUT,
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
        },
        asksUser: true,
      },
      async () => {
        if (clock.timer().state === "idle") {
          throw new ToolError("the timer is not running");
        }
        await confirmed(
          {
            title: "Cancel the timer?",
            details: [`${formatCountdown(clock.remaining())} left`],
            confirm: "Cancel Timer",
            destructive: true,
          },
          "cancel the timer",
        );
        return shownTimer(clock.cancelTimer());
      },
    );
}
