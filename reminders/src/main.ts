// Runs the reminders for a host at the other end of standard input, such
// as the WireOS launcher.

import { serveOnStdin } from "viewwire";
import { RemindersApp } from "./app.tsx";
import { Reminders } from "./reminders.ts";
import { SqliteReminderStore } from "./store.ts";

try {
  // Kept in memory until users log in and have storage of their own.
  const reminders = new Reminders(new SqliteReminderStore(":memory:"));
  await serveOnStdin(new RemindersApp(reminders));
} catch (error) {
  console.error(
    `reminders: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
