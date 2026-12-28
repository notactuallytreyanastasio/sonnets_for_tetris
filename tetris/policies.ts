import { occupied } from "./board.js";
import { nextRandom } from "./random.js";
import { HEIGHT, WIDTH } from "./types.js";
import type { Board, PlayingState } from "./types.js";
import type { Placement, Placements } from "./placements.js";

export interface PlacementPolicy {
  /** Return an offered placement id. Async evaluators are supported. */
  choose(state: PlayingState, placements: Placements): string | Promise<string>;
}

export interface PolicyFactory {
  readonly name: string;
  readonly description: string;
  readonly provenance?: Readonly<Record<string, string | number | boolean>>;
  /** A fresh instance per game prevents RNG/history from leaking between runs. */
  create(seed: number): PlacementPolicy;
}

export interface BoardFeatures {
  readonly aggregateHeight: number;
  readonly maxHeight: number;
  readonly holes: number;
  readonly bumpiness: number;
}

/** Baseline-only features: future model policies need not use this helper. */
export function boardFeatures(board: Board): BoardFeatures {
  let aggregateHeight = 0;
  let maxHeight = 0;
  let holes = 0;
  let bumpiness = 0;
  let previousHeight = 0;
  for (let x = 0; x < WIDTH; x++) {
    let height = 0;
    let covered = false;
    for (let y = 0; y < HEIGHT; y++) {
      if (occupied(board, x, y)) {
        if (!covered) height = HEIGHT - y;
        covered = true;
      } else if (covered) holes++;
    }
    aggregateHeight += height;
    maxHeight = Math.max(maxHeight, height);
    if (x > 0) bumpiness += Math.abs(height - previousHeight);
    previousHeight = height;
  }
  return Object.freeze({ aggregateHeight, maxHeight, holes, bumpiness });
}

// Deliberately simple, hand-chosen and untuned. This is a reference opponent,
// not a claim of optimal play, and never part of the placement enumerator.
export const HEURISTIC_WEIGHTS = Object.freeze({ lines: 8, aggregateHeight: -0.5, holes: -4, bumpiness: -0.3 });

export function heuristicValue(placement: Placement): number {
  if (placement.result.phase === "game-over") return -Infinity;
  const features = boardFeatures(placement.result.board);
  return HEURISTIC_WEIGHTS.lines * placement.linesCleared
    + HEURISTIC_WEIGHTS.aggregateHeight * features.aggregateHeight
    + HEURISTIC_WEIGHTS.holes * features.holes
    + HEURISTIC_WEIGHTS.bumpiness * features.bumpiness;
}

export const randomPolicy: PolicyFactory = Object.freeze({
  name: "random",
  description: "Uniform seeded selection among unique reachable placements",
  create(seed: number): PlacementPolicy {
    let rng = seed;
    return { choose(_state: PlayingState, placements: Placements): string {
      const [next, value] = nextRandom(rng);
      rng = next;
      const selected = placements[Math.floor(value * placements.length)];
      if (selected === undefined) throw new Error("Random placement index is out of bounds");
      return selected.id;
    } };
  },
});

export const heuristicPolicy: PolicyFactory = Object.freeze({
  name: "heuristic",
  description: "Untuned one-piece evaluator: +8 lines -0.5 height -4 holes -0.3 bumpiness; avoid top-out",
  create(_seed: number): PlacementPolicy {
    return { choose(_state: PlayingState, placements: Placements): string {
      let best = placements[0];
      let value = heuristicValue(best);
      for (const candidate of placements.slice(1)) {
        const score = heuristicValue(candidate);
        if (score > value) { best = candidate; value = score; }
      }
      return best.id;
    } };
  },
});

export const BASELINE_POLICIES: readonly PolicyFactory[] = Object.freeze([randomPolicy, heuristicPolicy]);
