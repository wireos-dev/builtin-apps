// Runs the calendar for a host at the other end of standard input, such
// as the WireOS launcher, and over the system channel, if it has one,
// reads the user's settings and offers its tools to an AI agent.

import { serveOnStdin } from "viewwire";
import { type Requester, Settings, connectSystemChannel } from "wireos";
import packageJson from "../package.json" with { type: "json" };
import { Questions } from "../../shared/src/confirm.ts";
import { regionOf } from "../../shared/src/region.ts";
import { CalendarApp } from "./calendar.tsx";
import { Calendar } from "./events.ts";
import { SqliteEventStore } from "./store.ts";
import { CALENDAR_SETTINGS } from "./settings.ts";
import { type CalendarToolsOptions, calendarTools } from "./tools.ts";

/** Answers the system's requests for the calendar's tools, over the
 * system channel, which an app has only with a permission, asking the
 * user before a change through `options`. The channel, if there is one. */
async function serveTools(
  calendar: Calendar,
  options: CalendarToolsOptions,
): Promise<Requester | undefined> {
  try {
    const channel = await connectSystemChannel();
    const tools = calendarTools(calendar, packageJson.version, options);
    channel.serve((request) => tools.handle(request));
    return channel;
  } catch (error) {
    console.error(`calendar: no tools: ${String(error)}`);
    return undefined;
  }
}

try {
  // Kept in memory until users log in and have storage of their own.
  const calendar = new Calendar(new SqliteEventStore(":memory:"));
  // The tools' questions are shown on the screen, in its days and times.
  const questions = new Questions();
  const screen: { app?: CalendarApp } = {};
  const channel = await serveTools(calendar, {
    confirm: questions.ask,
    region: () => screen.app?.userRegion ?? regionOf(),
  });
  const settings = await Settings.load(channel, CALENDAR_SETTINGS);
  screen.app = new CalendarApp(calendar, { settings, questions });
  await serveOnStdin(screen.app);
} catch (error) {
  console.error(
    `calendar: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
