import { bilingualFrame } from "./bilingual.js";
import { startTranslator } from "./translator.js";
import { setTimeout as delay } from "node:timers/promises";
import { createGame, step } from "./engine.js";
import { createPoetryMemory, decideDuet, evaluateDuetTurn, loadDuetModels } from "./duet.js";
import type { DuetDecision } from "./duet.js";
import type { LiveOptions } from "./live-options.js";
import { enumeratePlacements, replayPlacement } from "./placements.js";
import type { PlacementResult } from "./placements.js";
import { renderBoard } from "./render.js";
import type { GameState } from "./types.js";

export function liveFrame(state: GameState, seed: number, decision: DuetDecision | null): string {
  const verse = decision === null ? ["Writing the first verse…"] : decision.verse.text.split("\n").flatMap(line => {
    const symbols = Array.from(line);
    return symbols.length === 0 ? [""] : Array.from({ length: Math.ceil(symbols.length / 14) }, (_, i) => symbols.slice(i * 14, i * 14 + 14).join(""));
  });
  const side = ["ORIGINAL DAUGHTER", "", ...verse, "", "Skyline", decision?.skyline ?? "", "",
    decision === null ? "Evaluating reachable moves…" : `${decision.preferences.length} tied move(s)`,
    decision === null ? "" : decision.placementId === decision.firstTiedId ? "First maximum selected" : "Poetry changed the tie-break"];
  const board = renderBoard(state).split("\n").map((row, i) => `│${Array.from(row).join(" ")}│  ${side[i] ?? ""}`);
  return ["SONNETS FOR TETRIS", `Seed ${seed}   Pieces ${state.piecesLocked}   Lines ${state.lines}   Score ${state.score}`,
    "", "┌───────────────────┐", ...board, "└───────────────────┘", "# settled   @ falling   + landing   Ctrl-C to stop",
    "Geometry scores the moves. The verse breaks ties.", ""].join("\n");
}

export async function runLive(options: LiveOptions): Promise<void> {
  let stopped = false;
  const abort = new AbortController();
  const stop = (): void => { stopped = true; abort.abort(); };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
  const screen = options.format === "screen";
  if (screen) process.stdout.write("\x1b[?25l");
  async function pause(ms: number): Promise<void> {
    try { await delay(ms, undefined, { signal: abort.signal }); }
    catch (error: unknown) { if (!stopped) throw error; }
  }
  let translator = options.format === "json" || options.noTranslation ? undefined : startTranslator(abort.signal);
  let english = ["Loading translator…"];
  function draw(state: GameState, decision: DuetDecision | null): void {
    const columns = process.stdout.columns ?? 80;
    const frame = !translator ? liveFrame(state, options.seed, decision)
      : columns >= 65 ? bilingualFrame(state, options.seed, decision, english, columns)
      : liveFrame(state, options.seed, decision) + "ENGLISH · OPUS-MT\n" + english.join("\n") + "\n";
    if (process.send && process.env["SONNETS_BROADCAST"] === "1") {
      if (!translator) throw new Error("Broadcast requires the translation worker");
      if (decision) process.send({ frame, seed: options.seed, pieces: state.piecesLocked,
        lines: state.lines, score: state.score, board: renderBoard(state), chinese: decision.verse.text.split("\n"),
        english, turn: decision.turn, tie: decision.placementId !== decision.firstTiedId });
      return;
    }
    process.stdout.write((screen ? "\x1b[2J\x1b[H" : "") + frame + (translator && !screen ? "\n" : ""));
  }
  let state: PlacementResult = createGame(options.seed);
  try {
    if (options.format !== "json") draw(state, null);
    const models = loadDuetModels();
    let memory = createPoetryMemory(options.seed);
    while (!stopped && state.phase === "playing" && state.piecesLocked < options.pieceLimit) {
      const placements = enumeratePlacements(state);
      const evaluation = evaluateDuetTurn(models, state, placements);
      const decision = decideDuet(models, memory, state, evaluation);
      const placement = placements.find(p => p.id === decision.placementId);
      if (placement === undefined) throw new Error("Poetry returned an unknown placement");
      const next = replayPlacement(state, placement);
      if (translator) {
        try { english = await translator.translate(decision.verse.text); }
        catch {
          translator.close();
          translator = undefined;
          if (!stopped) console.error("Translation stopped. Continuing with original verse.");
        }
        if (stopped) break;
      }
      if (options.animate) {
        let animated: GameState = state;
        for (const action of placement.actions) {
          if (stopped) break;
          animated = step(animated, action); draw(animated, decision); await pause(35);
        }
      }
      if (stopped) break;
      state = next; memory = decision.memoryAfter;
      if (options.format === "json") console.log(JSON.stringify(decision));
      else draw(state, decision);
      await pause(options.delayMs); // Even zero yields to Ctrl-C and terminal I/O.
    }
    console.error(JSON.stringify({ seed: options.seed, pieces: state.piecesLocked, lines: state.lines,
      endReason: stopped ? "interrupted" : state.phase === "game-over" ? "top-out" : "piece-limit" }));
  } finally {
    translator?.close();
    process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop);
    if (screen) process.stdout.write("\x1b[?25h\n");
  }
}
