// Runs the reminders for a host at the other end of standard input, such
// as the WireOS launcher, and over the system channel, if it has one,
// reads the user's settings and offers their tools to an AI agent.

import { serveOnStdin } from "viewwire";
import { type Requester, Settings, connectSystemChannel } from "wireos";
import packageJson from "../package.json" with { type: "json" };
import { Questions } from "../../shared/src/confirm.ts";
import { regionOf } from "../../shared/src/region.ts";
import { RemindersApp } from "./app.tsx";
import { Reminders } from "./reminders.ts";
import { SqliteReminderStore } from "./store.ts";
import { REMINDERS_SETTINGS } from "./settings.ts";
import { type RemindersToolsOptions, remindersTools } from "./tools.ts";

/** Answers the system's requests for the reminders' tools, over the
 * system channel, which an app has only with a permission, asking the
 * user before a change through `options`. The channel, if there is one. */
async function serveTools(
  reminders: Reminders,
  options: RemindersToolsOptions,
): Promise<Requester | undefined> {
  try {
    const channel = await connectSystemChannel();
    const tools = remindersTools(reminders, packageJson.version, options);
    channel.serve((request) => tools.handle(request));
    return channel;
  } catch (error) {
    console.error(`reminders: no tools: ${String(error)}`);
    return undefined;
  }
}

try {
  // Kept in memory until users log in and have storage of their own.
  const reminders = new Reminders(new SqliteReminderStore(":memory:"));
  // The tools' questions are shown on the screen, in its days and times.
  const questions = new Questions();
  const screen: { app?: RemindersApp } = {};
  const channel = await serveTools(reminders, {
    confirm: questions.ask,
    region: () => screen.app?.userRegion ?? regionOf(),
  });
  const settings = await Settings.load(channel, REMINDERS_SETTINGS);
  screen.app = new RemindersApp(reminders, { settings, questions });
  await serveOnStdin(screen.app);
} catch (error) {
  console.error(
    `reminders: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
