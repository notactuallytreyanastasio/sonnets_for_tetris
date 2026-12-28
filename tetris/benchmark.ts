import { createGame } from "./engine.js";
import { enumeratePlacements, replayPlacement } from "./placements.js";
import type { PlacementPath, PlacementResult } from "./placements.js";
import type { PolicyFactory } from "./policies.js";
import type { GameOverState, PlayingState } from "./types.js";

export interface BenchmarkConfig {
  readonly seeds: readonly number[];
  readonly pieceLimit: number;
  readonly policySeed: number;
  readonly trace: boolean;
}

export interface TurnRecord {
  readonly placementId: string;
  readonly actions: PlacementPath;
  readonly linesCleared: number;
}

interface GameMetrics {
  readonly seed: number;
  readonly policySeed: number;
  readonly pieces: number;
  readonly lines: number;
  readonly score: number;
  readonly actions: number;
  readonly candidates: number;
  readonly enumerationMs: number;
  readonly selectionMs: number;
  readonly selectionCpuMs: number;
  readonly elapsedMs: number;
  readonly trace: readonly TurnRecord[] | null;
}

export type GameResult = GameMetrics & (
  | { readonly endReason: "top-out"; readonly finalState: GameOverState }
  | { readonly endReason: "piece-limit"; readonly finalState: PlayingState }
);

export interface BenchmarkSummary {
  readonly games: number;
  readonly topOuts: number;
  readonly cappedGames: number;
  readonly meanLines: number;
  readonly medianLines: number;
  readonly meanPieces: number;
  readonly meanScore: number;
  readonly meanCandidates: number;
  readonly meanEnumerationMs: number;
  readonly meanSelectionMs: number;
  readonly meanSelectionCpuMs: number;
}

export interface PolicyResult {
  readonly name: string;
  readonly description: string;
  readonly provenance?: Readonly<Record<string, string | number | boolean>>;
  readonly games: readonly GameResult[];
  readonly summary: BenchmarkSummary;
}

export interface BenchmarkReport {
  readonly version: 1;
  readonly ruleset: "simple-10x20-v1";
  readonly reachability: "bfs-no-clock-v1";
  readonly config: BenchmarkConfig;
  readonly policies: readonly PolicyResult[];
}
export interface BenchmarkProgress { readonly policy: string; readonly game: GameResult; }

export function validateBenchmarkConfig(config: BenchmarkConfig): BenchmarkConfig {
  if (config.seeds.length === 0 || new Set(config.seeds).size !== config.seeds.length) {
    throw new Error("Provide at least one seed, without duplicates");
  }
  for (const seed of [...config.seeds, config.policySeed]) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("Seeds must be unsigned 32-bit integers");
  }
  if (!Number.isSafeInteger(config.pieceLimit) || config.pieceLimit < 1) throw new Error("Piece limit must be a positive safe integer");
  return Object.freeze({ ...config, seeds: Object.freeze([...config.seeds]) });
}

async function runGame(factory: PolicyFactory, config: BenchmarkConfig, seed: number): Promise<GameResult> {
  // Policy draws never touch the game's seven-bag RNG. Pairing stays intact
  // even when policies use different numbers of random draws or controls.
  const policySeed = (config.policySeed ^ seed) >>> 0;
  const policy = factory.create(policySeed);
  let state: PlacementResult = createGame(seed);
  let actions = 0;
  let candidates = 0;
  let enumerationMs = 0;
  let selectionMs = 0;
  let selectionCpuMs = 0;
  const trace: TurnRecord[] = [];
  const start = performance.now();
  while (state.phase === "playing" && state.piecesLocked < config.pieceLimit) {
    const beforeEnumeration = performance.now();
    const placements = enumeratePlacements(state);
    enumerationMs += performance.now() - beforeEnumeration;
    candidates += placements.length;
    const beforeSelection = performance.now();
    const beforeCpu = process.cpuUsage();
    const id = await policy.choose(state, placements);
    const cpu = process.cpuUsage(beforeCpu);
    selectionMs += performance.now() - beforeSelection;
    selectionCpuMs += (cpu.user + cpu.system) / 1000;
    const placement = placements.find(candidate => candidate.id === id);
    if (placement === undefined) throw new Error(`Policy ${factory.name} returned an unknown placement id: ${String(id)}`);
    const next = replayPlacement(state, placement);
    actions += placement.actions.length;
    if (config.trace) trace.push(Object.freeze({ placementId: placement.id, actions: placement.actions, linesCleared: placement.linesCleared }));
    state = next;
  }
  const metrics: GameMetrics = { seed, policySeed,
    pieces: state.piecesLocked, lines: state.lines, score: state.score, actions, candidates,
    enumerationMs, selectionMs, selectionCpuMs, elapsedMs: performance.now() - start,
    trace: config.trace ? Object.freeze(trace) : null };
  return state.phase === "game-over"
    ? Object.freeze({ ...metrics, endReason: "top-out", finalState: state })
    : Object.freeze({ ...metrics, endReason: "piece-limit", finalState: state });
}

function summarize(games: readonly GameResult[]): BenchmarkSummary {
  const total = (select: (game: GameResult) => number): number => games.reduce((sum, game) => sum + select(game), 0);
  const lines = games.map(game => game.lines).sort((a, b) => a - b);
  const left = lines[Math.floor((lines.length - 1) / 2)];
  const right = lines[Math.floor(lines.length / 2)];
  if (left === undefined || right === undefined) throw new Error("Cannot summarize zero games");
  const pieces = total(game => game.pieces);
  const topOuts = games.filter(game => game.endReason === "top-out").length;
  return Object.freeze({ games: games.length, topOuts, cappedGames: games.length - topOuts,
    meanLines: total(game => game.lines) / games.length, medianLines: (left + right) / 2,
    meanPieces: pieces / games.length, meanScore: total(game => game.score) / games.length,
    meanCandidates: total(game => game.candidates) / pieces,
    meanEnumerationMs: total(game => game.enumerationMs) / pieces,
    meanSelectionMs: total(game => game.selectionMs) / pieces,
    meanSelectionCpuMs: total(game => game.selectionCpuMs) / pieces });
}

/** Gameplay is deterministic for deterministic policies; wall-clock timings are not. */
export async function runBenchmark(input: BenchmarkConfig, factories: readonly PolicyFactory[],
  onGameComplete?: (progress: BenchmarkProgress) => void): Promise<BenchmarkReport> {
  const config = validateBenchmarkConfig(input);
  if (factories.length === 0 || factories.some(factory => factory.name.trim() === "")
    || new Set(factories.map(factory => factory.name)).size !== factories.length) {
    throw new Error("Provide policies with distinct nonempty names");
  }
  const policies: PolicyResult[] = [];
  // Sequential runs avoid CPU contention distorting per-decision timings.
  for (const factory of factories) {
    const games: GameResult[] = [];
    for (const seed of config.seeds) {
      try {
        const game = await runGame(factory, config, seed);
        games.push(game);
        onGameComplete?.(Object.freeze({ policy: factory.name, game }));
      }
      catch (error: unknown) {
        throw new Error(`Benchmark failed for ${factory.name}, seed ${seed}`, { cause: error });
      }
    }
    policies.push(Object.freeze({ name: factory.name, description: factory.description,
      ...(factory.provenance === undefined ? {} : { provenance: Object.freeze({ ...factory.provenance }) }),
      games: Object.freeze(games), summary: summarize(games) }));
  }
  return Object.freeze({ version: 1, ruleset: "simple-10x20-v1", reachability: "bfs-no-clock-v1",
    config, policies: Object.freeze(policies) });
}
