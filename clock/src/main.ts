// Runs Clock for a host at the other end of standard input, such as the
// WireOS launcher, and over the system channel, if it has one, reads the
// user's settings and offers its tools to an AI agent.

import { serveOnStdin } from "viewwire";
import { type Requester, Settings, connectSystemChannel } from "wireos";
import packageJson from "../package.json" with { type: "json" };
import { Questions } from "../../shared/src/confirm.ts";
import { regionOf } from "../../shared/src/region.ts";
import { ClockApp } from "./app.tsx";
import { Clock } from "./clock.ts";
import { CLOCK_SETTINGS } from "./settings.ts";
import { type ClockToolsOptions, clockTools } from "./tools.ts";

/** Answers the system's requests for Clock's tools, over the system
 * channel, which an app has only with a permission, asking the user
 * before a change through `options`. The channel, if there is one. */
async function serveTools(
  clock: Clock,
  options: ClockToolsOptions,
): Promise<Requester | undefined> {
  try {
    const channel = await connectSystemChannel();
    const tools = clockTools(clock, packageJson.version, options);
    channel.serve((request) => tools.handle(request));
    return channel;
  } catch (error) {
    console.error(`clock: no tools: ${String(error)}`);
    return undefined;
  }
}

try {
  // Kept in memory until users have storage of their own.
  const clock = new Clock();
  const questions = new Questions();
  const screen: { app?: ClockApp } = {};
  const channel = await serveTools(clock, {
    confirm: questions.ask,
    region: () => screen.app?.userRegion ?? regionOf(),
  });
  const settings = await Settings.load(channel, CLOCK_SETTINGS);
  screen.app = new ClockApp(clock, { settings, questions });
  await serveOnStdin(screen.app);
} catch (error) {
  console.error(
    `clock: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
