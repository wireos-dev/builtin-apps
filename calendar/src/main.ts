// Runs the calendar for a host at the other end of standard input, such
// as the WireOS launcher, and over the system channel, if it has one,
// reads the user's settings and offers its tools to an AI agent.

import { serveOnStdin } from "viewwire";
import { type Requester, Settings, connectSystemChannel } from "wireos";
import packageJson from "../package.json" with { type: "json" };
import { CalendarApp } from "./calendar.tsx";
import { Calendar } from "./events.ts";
import { SqliteEventStore } from "./store.ts";
import { CALENDAR_SETTINGS } from "./settings.ts";
import { calendarTools } from "./tools.ts";

/** Answers the system's requests for the calendar's tools, over the
 * system channel, which an app has only with a permission. The channel,
 * if there is one. */
async function serveTools(calendar: Calendar): Promise<Requester | undefined> {
  try {
    const channel = await connectSystemChannel();
    const tools = calendarTools(calendar, packageJson.version);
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
  const channel = await serveTools(calendar);
  const settings = await Settings.load(channel, CALENDAR_SETTINGS);
  await serveOnStdin(new CalendarApp(calendar, { settings }));
} catch (error) {
  console.error(
    `calendar: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
