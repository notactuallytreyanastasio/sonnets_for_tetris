import assert from "node:assert/strict";
import type { BenchmarkReport, PolicyResult } from "./benchmark.js";
import { createGame, step } from "./engine.js";
import type { GameState } from "./types.js";

/** Fixed before evaluating these seeds; these are acceptance tests, not tuning data. */
export const PERFORMANCE_TARGET = Object.freeze({ version: "sane-play-v1",
  seeds: Object.freeze(Array.from({ length: 20 }, (_, i) => 1000 + i)), pieceLimit: 200,
  meanPiecesAtLeast: 100, meanLinesAtLeast: 20, meanSelectionMsBelow: 1000, policySeed: 0 });
export interface PerformanceAssessment {
  readonly passed: boolean;
  readonly checks: Readonly<Record<string, boolean>>;
  readonly replayedTurns: number;
  readonly paired: readonly { readonly seed: number; readonly piecesGain: number; readonly linesGain: number }[];
}

/** Independently replay every saved action; no enumerator or model is involved. */
export function verifyBenchmarkReplay(report: BenchmarkReport): number {
  let turns = 0;
  for (const policy of report.policies) for (const game of policy.games) {
    if (game.trace === null) throw new Error("Replay verification requires traces");
    let state: GameState = createGame(game.seed);
    for (const turn of game.trace) {
      const before: number = state.lines;
      for (const action of turn.actions) state = step(state, action);
      assert.equal(state.lines - before, turn.linesCleared);
      turns++;
    }
    assert.deepEqual(state, game.finalState);
    assert.equal(state.piecesLocked, game.pieces);
    assert.equal(state.lines, game.lines);
    assert.equal(state.score, game.score);
  }
  return turns;
}

export function assessPerformance(report: BenchmarkReport): PerformanceAssessment {
  const find = (name: string): PolicyResult => {
    const result = report.policies.find(p => p.name === name);
    if (result === undefined) throw new Error(`Missing policy ${name}`);
    return result;
  };
  const edited = find("daughter-geometry-v1");
  const random = find("random");
  find("heuristic");
  const t = PERFORMANCE_TARGET;
  assert.deepEqual(report.config.seeds, t.seeds);
  assert.equal(report.config.pieceLimit, t.pieceLimit);
  assert.equal(report.config.policySeed, t.policySeed);
  for (const policy of report.policies) assert.deepEqual(policy.games.map(g => g.seed), t.seeds);
  const replayedTurns = verifyBenchmarkReplay(report);
  const checks = Object.freeze({ survival: edited.summary.meanPieces >= t.meanPiecesAtLeast,
    lineClears: edited.summary.meanLines >= t.meanLinesAtLeast,
    survivalAboveRandom: edited.summary.meanPieces > random.summary.meanPieces,
    lineClearsAboveRandom: edited.summary.meanLines > random.summary.meanLines,
    selectionLatency: edited.summary.meanSelectionMs < t.meanSelectionMsBelow });
  const paired = edited.games.map(game => {
    const baseline = random.games.find(other => other.seed === game.seed);
    if (baseline === undefined) throw new Error("Missing paired random seed");
    return Object.freeze({ seed: game.seed, piecesGain: game.pieces - baseline.pieces, linesGain: game.lines - baseline.lines });
  });
  return Object.freeze({ passed: Object.values(checks).every(Boolean), checks, replayedTurns, paired: Object.freeze(paired) });
}
