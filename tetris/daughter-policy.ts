import { clearedLines, createBoardTokenCodec, TOKEN_PROTOCOL } from "./board-tokens.js";
import type { BoardTokenCodec, CandidateObservation } from "./board-tokens.js";
import { loadOriginalDaughter, ORIGINAL_ASSETS } from "./daughter-model.js";
import type { DaughterModel } from "./daughter-model.js";
import type { Placement } from "./placements.js";
import type { PolicyFactory } from "./policies.js";

export function daughterScore(model: DaughterModel, codec: BoardTokenCodec, placement: Placement): number {
  return observationScore(model, codec, { board: placement.result.board,
    linesCleared: clearedLines(placement.linesCleared), terminal: placement.result.phase === "game-over" });
}

export function observationScore(model: DaughterModel, codec: BoardTokenCodec, observation: CandidateObservation): number {
  const prompt = codec.encodeCandidate(observation);
  if (Array.from(prompt).length > model.contextLength) throw new Error("Candidate exceeds model context");
  const context = model.context();
  context.write(prompt);
  const probabilities = context.logProbs();
  const positive = probabilities[TOKEN_PROTOCOL.positive];
  const negative = probabilities[TOKEN_PROTOCOL.negative];
  if (positive === undefined || negative === undefined || !Number.isFinite(positive) || !Number.isFinite(negative)) {
    throw new Error("Readout log probabilities must be finite");
  }
  return positive - negative;
}

export function createOriginalDaughterPolicy(): PolicyFactory {
  const model = loadOriginalDaughter();
  const codec = createBoardTokenCodec(model.vocabulary);
  const positiveToken = model.vocabulary[TOKEN_PROTOCOL.positive];
  const negativeToken = model.vocabulary[TOKEN_PROTOCOL.negative];
  if (positiveToken === undefined || negativeToken === undefined) throw new Error("Missing readout tokens");
  return Object.freeze({
    name: "daughter-original",
    description: "Unmodified Daughter; half-row-v1 candidate tokens; maximize logP(vocab[74])-logP(vocab[75]); no heuristic filtering",
    provenance: Object.freeze({ codec: TOKEN_PROTOCOL.version, candidateTokens: TOKEN_PROTOCOL.candidateLength,
      weightsSha256: ORIGINAL_ASSETS["weights.bin"], inferenceSha256: ORIGINAL_ASSETS["model.js"],
      metadataSha256: ORIGINAL_ASSETS["metadata.json"], positiveToken, negativeToken,
      positiveIndex: TOKEN_PROTOCOL.positive, negativeIndex: TOKEN_PROTOCOL.negative,
      readout: "log-probability-margin-v1", tieBreak: "first-enumerated", runtime: process.version }),
    create: () => ({ choose: (_state, placements): string => {
      let best = placements[0];
      let bestScore = daughterScore(model, codec, best);
      for (const placement of placements.slice(1)) {
        const score = daughterScore(model, codec, placement);
        if (score > bestScore) { best = placement; bestScore = score; }
      }
      return best.id;
    } }),
  } satisfies PolicyFactory);
}
