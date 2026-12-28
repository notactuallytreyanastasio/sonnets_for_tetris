import { randomInt } from "node:crypto";
import { emitKeypressEvents } from "node:readline";
import type { Key } from "node:readline";
import { parseArgs } from "node:util";
import { createGame, gravityMilliseconds, step } from "./engine.js";
import { renderTerminal } from "./render.js";
import { ACTIONS, isAction } from "./types.js";
import type { Action, GameState } from "./types.js";

const HELP = `Usage: npm run tetris -- [options]

  --seed N       unsigned 32-bit seed (default random)
  --moves LIST   comma-separated actions; run without a terminal or clock
  --json         output the final complete state as JSON; no interactive mode
  --help         show this help

Actions: ${ACTIONS.join(", ")}

Interactive: arrows/WASD, x/z rotate, space drop, p pause, r restart, q quit.
Restart reuses the seed. Engine rules and representation: tetris/README.md
`;

function keyboardAction(key: Key): Action | undefined {
  switch (key.name) {
    case "a": case "left": return "left";
    case "d": case "right": return "right";
    case "w": case "x": case "up": return "rotate-cw";
    case "z": return "rotate-ccw";
    case "s": case "down": return "soft-drop";
    case "space": return "hard-drop";
    case "p": return "toggle-pause";
    default: return undefined;
  }
}

function play(seed: number): void {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("Interactive play needs a terminal. Use --json or --moves for headless play.");
  }
  let state: GameState = createGame(seed);
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const wasRaw = process.stdin.isRaw;
  const render = (): void => { process.stdout.write(`\x1b[H\x1b[J${renderTerminal(state)}\nSeed ${seed}\n`); };
  const schedule = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (state.phase === "playing" && !stopped) {
      timer = setTimeout(() => {
        state = step(state, "tick");
        render();
        schedule();
      }, gravityMilliseconds(state));
    }
  };
  const cleanup = (): void => {
    if (stopped) return;
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    process.stdin.off("keypress", onKey);
    process.stdin.off("end", cleanup);
    process.stdout.off("resize", render);
    process.off("SIGINT", cleanup);
    process.off("SIGTERM", cleanup);
    process.off("exit", cleanup);
    process.stdin.setRawMode(wasRaw);
    process.stdin.pause();
    process.stdout.write("\x1b[?25h\x1b[?1049l");
  };
  const onKey = (_text: string, key: Key): void => {
    if (key.name === "q" || (key.ctrl && key.name === "c")) { cleanup(); return; }
    const previous = state;
    if (key.name === "r") state = createGame(seed);
    else {
      const action = keyboardAction(key);
      if (action === undefined) return;
      state = step(state, action);
    }
    render();
    // Lateral movement must not postpone gravity. A new piece, restart, or
    // pause transition gets a fresh interval.
    if (key.name === "r" || state.phase !== previous.phase || state.piecesLocked !== previous.piecesLocked) schedule();
  };
  emitKeypressEvents(process.stdin);
  process.on("exit", cleanup);
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);
  process.stdin.on("end", cleanup);
  process.stdout.on("resize", render);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on("keypress", onKey);
  process.stdout.write("\x1b[?1049h\x1b[?25l");
  render();
  schedule();
}

function main(): void {
  const { values } = parseArgs({ options: {
    seed: { type: "string" }, moves: { type: "string" },
    json: { type: "boolean" }, help: { type: "boolean" },
  } });
  if (values.help) { console.log(HELP); return; }
  if (values.seed !== undefined && !/^\d+$/.test(values.seed)) throw new Error("Seed must be an unsigned 32-bit integer");
  const seed = values.seed === undefined ? randomInt(2 ** 32) : Number(values.seed);
  let state: GameState = createGame(seed);
  if (values.moves !== undefined || values.json) {
    const actions = values.moves === undefined || values.moves === "" ? [] : values.moves.split(",");
    for (const text of actions) {
      const action = text.trim();
      if (!isAction(action)) throw new Error(`Unknown action: ${JSON.stringify(action)}`);
      state = step(state, action);
    }
    console.log(values.json ? JSON.stringify(state, null, 2) : renderTerminal(state));
    return;
  }
  play(seed);
}

try { main(); }
catch (error: unknown) {
  console.error(`tetris: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
