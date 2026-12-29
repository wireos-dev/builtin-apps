// Runs the calendar for a host at the other end of standard input, such
// as the WireOS launcher, and offers its tools to an AI agent over the
// system channel, if it has one.

import { serveOnStdin } from "viewwire";
import { connectSystemChannel } from "wireos";
import packageJson from "../package.json" with { type: "json" };
import { CalendarApp } from "./calendar.tsx";
import { Calendar } from "./events.ts";
import { SqliteEventStore } from "./store.ts";
import { calendarTools } from "./tools.ts";

/** Answers the system's requests for the calendar's tools, over the
 * system channel, which an app has only with a permission. */
async function serveTools(calendar: Calendar): Promise<void> {
  try {
    const channel = await connectSystemChannel();
    const tools = calendarTools(calendar, packageJson.version);
    channel.serve((request) => tools.handle(request));
  } catch (error) {
    console.error(`calendar: no tools: ${String(error)}`);
  }
}

try {
  // Kept in memory until users log in and have storage of their own.
  const calendar = new Calendar(new SqliteEventStore(":memory:"));
  await serveTools(calendar);
  await serveOnStdin(new CalendarApp(calendar));
} catch (error) {
  console.error(
    `calendar: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
