import { LIVE_HELP, parseLiveArgs } from "./live-options.js";
import { runLive } from "./live.js";
try {
  const options = parseLiveArgs(process.argv.slice(2), (process.stdout.isTTY === true && process.env["TERM"] !== "dumb")
    || (process.send !== undefined && process.env["SONNETS_BROADCAST"] === "1"));
  if (options.kind === "help") console.log(LIVE_HELP);
  else await runLive(options);
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
