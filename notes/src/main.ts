// Runs the notes for a host at the other end of standard input, such as
// the WireOS launcher. Over the system channel, if it has one, it sets
// its system menu and offers its tools to an AI agent.

import { serveOnStdin } from "viewwire";
import { type MenuArea, Menu, connectSystemChannel } from "wireos";
import packageJson from "../package.json" with { type: "json" };
import { NotesApp } from "./app.tsx";
import { MemoryFiles } from "./files.ts";
import { Notes } from "./notes.ts";
import { notesTools } from "./tools.ts";

/** The system menu, over the system channel, which an app has only with
 * a permission; without it the toolbar is enough. The channel answers
 * the system's requests for the notes' tools too. */
async function systemChannel(notes: Notes): Promise<MenuArea | undefined> {
  try {
    const channel = await connectSystemChannel();
    const tools = notesTools(notes, packageJson.version);
    channel.serve((request) => tools.handle(request));
    return new Menu(channel);
  } catch (error) {
    console.error(`notes: no system channel: ${String(error)}`);
    return undefined;
  }
}

try {
  // Kept in memory until users log in and have storage of their own.
  const notes = new Notes(new MemoryFiles());
  const menu = await systemChannel(notes);
  await serveOnStdin(new NotesApp(notes, menu === undefined ? {} : { menu }));
} catch (error) {
  console.error(
    `notes: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
