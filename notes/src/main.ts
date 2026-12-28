// Runs the notes for a host at the other end of standard input, such as
// the WireOS launcher.

import { serveOnStdin } from "viewwire";
import { type MenuArea, Menu, connectSystemChannel } from "wireos";
import { NotesApp } from "./app.tsx";
import { MemoryFiles } from "./files.ts";
import { Notes } from "./notes.ts";

/** The system menu, over the system channel, which an app has only with
 * the permission `menu`; without it the toolbar is enough. */
async function systemMenu(): Promise<MenuArea | undefined> {
  try {
    return new Menu(await connectSystemChannel());
  } catch (error) {
    console.error(`notes: no system menu: ${String(error)}`);
    return undefined;
  }
}

try {
  // Kept in memory until users log in and have storage of their own.
  const notes = new Notes(new MemoryFiles());
  const menu = await systemMenu();
  await serveOnStdin(new NotesApp(notes, menu === undefined ? {} : { menu }));
} catch (error) {
  console.error(
    `notes: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
