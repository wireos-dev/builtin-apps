// Runs the calculator for a host at the other end of standard input, such
// as the WireOS launcher.

import { serveOnStdin } from "viewwire";
import { Calculator } from "./calculator.ts";

try {
  await serveOnStdin(new Calculator());
} catch (error) {
  console.error(
    `calculator: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
