export interface LiveOptions {
  readonly kind: "run";
  readonly seed: number;
  readonly pieceLimit: number;
  readonly delayMs: number;
  readonly noTranslation?: boolean;
  readonly animate: boolean;
  readonly format: "screen" | "plain" | "json";
}
export type LiveRequest = LiveOptions | { readonly kind: "help" };
export function parseLiveArgs(args: readonly string[], terminal: boolean): LiveRequest {
  if (args.includes("--help") || args.includes("-h")) return { kind: "help" };
  let seed = 42;
  let pieceLimit = 50;
  let delayMs: number | undefined;
  let format: LiveOptions["format"] = terminal ? "screen" : "plain";
  let explicitFormat: "plain" | "json" | undefined;
  let animate = true;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json" || arg === "--plain") {
      const requested = arg === "--json" ? "json" : "plain";
      if (explicitFormat !== undefined && explicitFormat !== requested) throw new Error("Choose either --plain or --json");
      explicitFormat = requested; format = requested;
    } else if (arg === "--no-translation") continue;
    else if (arg === "--no-animation") animate = false;
    else if (arg === "--seed" || arg === "--pieces" || arg === "--delay") {
      const text = args[++i];
      const maximum = arg === "--seed" ? 0xffffffff : 10000;
      if (text === undefined || !/^\d+$/.test(text)) throw new Error(`Missing or invalid ${arg}`);
      const value = Number(text);
      if (!Number.isSafeInteger(value) || value < (arg === "--pieces" ? 1 : 0) || value > maximum) throw new Error(`Invalid ${arg}`);
      if (arg === "--seed") seed = value;
      else if (arg === "--pieces") pieceLimit = value;
      else delayMs = value;
    } else throw new Error(`Unknown option: ${String(arg)}. Use --help.`);
  }
  return Object.freeze({ kind: "run", seed, pieceLimit, delayMs: delayMs ?? (format === "json" ? 0 : 750),
    ...(args.includes("--no-translation") ? { noTranslation: true } : {}),
    format, animate: animate && format === "screen" });
}
export const LIVE_HELP = `Sonnets for Tetris — live poetry and game\n\nUsage: node sonnets-for-tetris.mjs [options]\n\n  --seed N          Reproducible game and poetry seed (default 42)\n  --pieces N        Stop after N pieces (default 50; maximum 10000)\n  --delay MS        Pause after each piece (default 750; JSON default 0)\n  --no-translation  Disable the optional local English translation\n  --no-animation    Show completed placements only\n  --plain           Print frames without terminal controls\n  --json            One complete decision record per line\n  --help            Show this help\n\nCtrl-C stops cleanly. # settled · @ falling · + landing.\nThe programmed geometry heuristic scores moves; original Daughter writes\n28 characters per turn and breaks score ties. Two preserved models; no training.\nPlacement play uses the project's simplified rules, without automatic gravity.\n`;
