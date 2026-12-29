// Runs the reminders for a host at the other end of standard input, such
// as the WireOS launcher, and offers their tools to an AI agent over the
// system channel, if it has one.

import { serveOnStdin } from "viewwire";
import { connectSystemChannel } from "wireos";
import packageJson from "../package.json" with { type: "json" };
import { RemindersApp } from "./app.tsx";
import { Reminders } from "./reminders.ts";
import { SqliteReminderStore } from "./store.ts";
import { remindersTools } from "./tools.ts";

/** Answers the system's requests for the reminders' tools, over the
 * system channel, which an app has only with a permission. */
async function serveTools(reminders: Reminders): Promise<void> {
  try {
    const channel = await connectSystemChannel();
    const tools = remindersTools(reminders, packageJson.version);
    channel.serve((request) => tools.handle(request));
  } catch (error) {
    console.error(`reminders: no tools: ${String(error)}`);
  }
}

try {
  // Kept in memory until users log in and have storage of their own.
  const reminders = new Reminders(new SqliteReminderStore(":memory:"));
  await serveTools(reminders);
  await serveOnStdin(new RemindersApp(reminders));
} catch (error) {
  console.error(
    `reminders: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
