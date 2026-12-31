// Runs Weather for a host at the other end of standard input, such as
// the WireOS launcher. Over the system channel it fetches forecasts
// through the system, which has the network and asks the user once for
// each host, reads the user's settings, and offers its tools to an AI
// agent.

import { serveOnStdin } from "viewwire";
import { Net, Settings, connectSystemChannel } from "wireos";
import packageJson from "../package.json" with { type: "json" };
import { Questions } from "../../shared/src/confirm.ts";
import { WeatherApp } from "./app.tsx";
import { WEATHER_SETTINGS } from "./settings.ts";
import { weatherTools } from "./tools.ts";
import { Weather, WeatherError } from "./weather.ts";

/** The system channel, if the app has one. */
async function connect(): Promise<
  Awaited<ReturnType<typeof connectSystemChannel>> | undefined
> {
  try {
    return await connectSystemChannel();
  } catch (error) {
    console.error(`weather: no system channel: ${String(error)}`);
    return undefined;
  }
}

try {
  const channel = await connect();
  const net = channel === undefined ? undefined : new Net(channel);
  // Kept in memory until users have storage of their own.
  const weather = new Weather(async (url) => {
    if (net === undefined) {
      throw new WeatherError("WireOS gave Weather no way to the internet");
    }
    return net.json(url);
  });
  const questions = new Questions();
  const screen: { app?: WeatherApp } = {};
  if (channel !== undefined) {
    const tools = weatherTools(weather, packageJson.version, {
      confirm: questions.ask,
      language: () => screen.app?.language ?? "en",
      shown: () => screen.app?.shown,
    });
    channel.serve((request) => tools.handle(request));
  }
  const settings = await Settings.load(channel, WEATHER_SETTINGS);
  screen.app = new WeatherApp(weather, { settings, questions });
  await serveOnStdin(screen.app);
} catch (error) {
  console.error(
    `weather: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
