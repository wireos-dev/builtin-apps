// Runs the calendar for a host at the other end of standard input, such
// as the WireOS launcher.

import { serveOnStdin } from "viewwire";
import { CalendarApp } from "./calendar.tsx";
import { Calendar } from "./events.ts";
import { SqliteEventStore } from "./store.ts";

try {
  // Kept in memory until users log in and have storage of their own.
  const calendar = new Calendar(new SqliteEventStore(":memory:"));
  await serveOnStdin(new CalendarApp(calendar));
} catch (error) {
  console.error(
    `calendar: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
