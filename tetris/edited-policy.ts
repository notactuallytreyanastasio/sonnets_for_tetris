import { clearedLines, createBoardTokenCodec, TOKEN_PROTOCOL } from "./board-tokens.js";
import type { BoardTokenCodec, CandidateObservation } from "./board-tokens.js";
import { buildEvaluatorWeights, loadGeometryModel, logMargin } from "./column-heights.js";
import type { DaughterContext, DaughterModel } from "./daughter-model.js";
import type { PolicyFactory } from "./policies.js";

interface PromptBranch {
  readonly children: Map<string, PromptBranch>;
  readonly indices: number[];
}
function branch(): PromptBranch { return { children: new Map(), indices: [] }; }

/** Share identical token prefixes only. Scores and candidate order are unchanged. */
export function scoreObservations(model: DaughterModel, codec: BoardTokenCodec,
  observations: readonly CandidateObservation[]): readonly number[] {
  return evaluateObservations(model, codec, observations, probabilities => logMargin(probabilities, TOKEN_PROTOCOL.positive));
}

/** Run the same cached inference with a typed readout of the final vector. */
export function evaluateObservations<T>(model: DaughterModel, codec: BoardTokenCodec,
  observations: readonly CandidateObservation[], readout: (probabilities: Float32Array) => T): readonly T[] {
  const root = branch();
  for (const [index, observation] of observations.entries()) {
    let node = root;
    const symbols = Array.from(codec.encodeCandidate(observation));
    if (symbols.length > model.contextLength) throw new Error("Candidate exceeds model context");
    for (const symbol of symbols) {
      let child = node.children.get(symbol);
      if (child === undefined) { child = branch(); node.children.set(symbol, child); }
      node = child;
    }
    node.indices.push(index);
  }
  const results = new Map<number, T>();
  function visit(node: PromptBranch, context: DaughterContext): void {
    if (node.indices.length > 0) {
      const value = readout(context.logProbs());
      for (const index of node.indices) results.set(index, value);
    }
    for (const [symbol, child] of node.children) {
      const next = context.fork();
      next.write(symbol);
      visit(child, next);
    }
  }
  visit(root, model.context());
  return Object.freeze(observations.map((_observation, index) => {
    const result = results.get(index);
    if (result === undefined) throw new Error("Missing model readout");
    return result;
  }));
}

export function createEditedDaughterPolicy(): PolicyFactory {
  const model = loadGeometryModel("geometry-evaluator-v1");
  const codec = createBoardTokenCodec(model.vocabulary);
  const manifest = buildEvaluatorWeights().manifest;
  return Object.freeze({ name: "daughter-geometry-v1",
    description: "Hand-compiled geometry evaluator in Daughter weights; raw model margins; shared token prefixes; no training",
    provenance: Object.freeze({ weightsSha256: manifest.weightsSha256, originalSha256: manifest.originalSha256,
      inferenceSha256: manifest.inferenceSha256, metadataSha256: manifest.metadataSha256,
      codec: manifest.codec, readout: "scaled-geometry-margin-v1", candidateTokens: 44,
      tieBreak: "first-enumerated", cache: "per-decision-token-prefix-trie-v1", runtime: process.version }),
    create: () => ({ choose: (_state, placements): string => {
      const scores = scoreObservations(model, codec, placements.map(placement => ({ board: placement.result.board,
        linesCleared: clearedLines(placement.linesCleared), terminal: placement.result.phase === "game-over" })));
      let best = placements[0];
      let bestScore = -Infinity;
      for (const [index, placement] of placements.entries()) {
        const score = scores[index];
        if (score === undefined) throw new Error("Missing candidate score");
        if (score > bestScore) { best = placement; bestScore = score; }
      }
      return best.id;
    } }),
  } satisfies PolicyFactory);
}
