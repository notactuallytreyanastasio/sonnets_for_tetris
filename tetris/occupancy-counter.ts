import { readFileSync } from "node:fs";
import { createBoardTokenCodec, TOKEN_PROTOCOL } from "./board-tokens.js";
import type { BoardTokenCodec, CandidateObservation } from "./board-tokens.js";
import { loadEditedDaughter, ORIGINAL_ASSETS, readOriginalAsset } from "./daughter-model.js";
import type { DaughterModel } from "./daughter-model.js";
import { observationScore } from "./daughter-policy.js";
import { WeightEditor, originalLayout, weightHash } from "./weight-editor.js";
import type { TensorChange } from "./weight-editor.js";

export const COUNTER_SPEC = Object.freeze({ version: "occupancy-v1", width: 128,
  ballast: 2 ** 20, embeddingNormSquared: 25, rmsEpsilon: 1e-6, tolerance: 0.001,
  inputCountDimension: 0, balanceDimension: 1, ballastDimension: 2, sumDimension: 3 });
export const COUNTER_DIRECTORY = new URL("../../tetris/experiments/occupancy-v1/", import.meta.url);

export interface CounterManifest {
  readonly version: "occupancy-v1";
  readonly originalSha256: string;
  readonly weightsSha256: string;
  readonly inferenceSha256: string;
  readonly metadataSha256: string;
  readonly codec: string;
  readonly readout: "log-probability-margin-v1";
  readonly spec: typeof COUNTER_SPEC;
  readonly changedValues: number;
  readonly totalValues: number;
  readonly tensors: readonly TensorChange[];
}
export interface CounterArtifact {
  readonly weights: Uint8Array;
  readonly manifest: CounterManifest;
}

/** Compile-time five-bit lookup. Inference never computes a board popcount. */
function halfCount(value: number): number {
  let count = 0;
  for (let bit = 0; bit < 5; bit++) count += (value >>> bit) & 1;
  return count;
}

export function buildCounterWeights(): CounterArtifact {
  const original = readOriginalAsset("weights.bin");
  const editor = new WeightEditor(original, originalLayout());
  // Remove descriptor contributions; keep unused descriptor/word tables intact.
  editor.zero("input.meaning");
  editor.zero("output.meaning");
  for (let token = 0; token <= TOKEN_PROTOCOL.query; token++) {
    if (token !== 1) editor.zeroColumn("input.word", token);
  }
  for (const bank of [TOKEN_PROTOCOL.leftStart, TOKEN_PROTOCOL.rightStart]) {
    for (let value = 0; value < 32; value++) {
      const count = halfCount(value);
      editor.set("input.word", 0, bank + value, count);
      editor.set("input.word", 1, bank + value, Math.sqrt(25 - count * count));
    }
  }
  editor.set("input.word", 2, TOKEN_PROTOCOL.query, COUNTER_SPEC.ballast);
  for (const matrix of ["q", "k", "v", "o"]) editor.zero(`layers.0.heads.0.${matrix}`);
  // Uniform at the query position. Earlier queries do not affect cached V values.
  for (let position = 0; position < 128; position++) editor.set("position.0", 43, position, 0);
  editor.set("layers.0.heads.0.v", 0, 0, 1);
  editor.set("layers.0.heads.0.o", 3, 0, 44 * Math.sqrt(25 / 128 + 1e-6));
  for (const name of ["layers.0.heads.1.o", "layers.1.heads.0.o", "layers.1.heads.1.o", "layers.0.second", "layers.1.second"]) editor.zero(name);
  for (const [token, sign] of [[TOKEN_PROTOCOL.positive, 1], [TOKEN_PROTOCOL.negative, -1]] as const) {
    editor.zeroColumn("output.word", token);
    editor.set("output.word", 3, token, sign * COUNTER_SPEC.ballast / (2 * Math.sqrt(128)));
    editor.set("bias", 43, token, 0);
  }
  const weights = editor.bytes();
  const tensors = editor.changes(original);
  const manifest: CounterManifest = Object.freeze({ version: "occupancy-v1",
    originalSha256: ORIGINAL_ASSETS["weights.bin"], weightsSha256: weightHash(weights),
    inferenceSha256: ORIGINAL_ASSETS["model.js"], metadataSha256: ORIGINAL_ASSETS["metadata.json"],
    codec: TOKEN_PROTOCOL.version, readout: "log-probability-margin-v1", spec: COUNTER_SPEC,
    changedValues: tensors.reduce((n, t) => n + t.changed, 0), totalValues: original.length / 4, tensors });
  return Object.freeze({ weights, manifest });
}

export function loadCounterModel(directory = COUNTER_DIRECTORY): DaughterModel {
  const raw: unknown = JSON.parse(readFileSync(new URL("manifest.json", directory), "utf8"));
  if (typeof raw !== "object" || raw === null || !("version" in raw) || raw.version !== "occupancy-v1"
    || !("weightsSha256" in raw) || typeof raw.weightsSha256 !== "string" || !/^[a-f0-9]{64}$/.test(raw.weightsSha256)) {
    throw new Error("Invalid counter manifest");
  }
  const weights = readFileSync(new URL("weights.bin", directory));
  // This loader names a specific reproducible experiment, not arbitrary edits.
  if (raw.weightsSha256 !== buildCounterWeights().manifest.weightsSha256) throw new Error("Counter manifest does not match the deterministic construction");
  return loadEditedDaughter(weights, raw.weightsSha256);
}

export interface OccupancyCounter {
  readonly model: DaughterModel;
  readonly codec: BoardTokenCodec;
  count(observation: CandidateObservation): number;
}
export function createOccupancyCounter(model: DaughterModel = loadCounterModel()): OccupancyCounter {
  const codec = createBoardTokenCodec(model.vocabulary);
  return Object.freeze({ model, codec, count: (observation: CandidateObservation) => observationScore(model, codec, observation) });
}
