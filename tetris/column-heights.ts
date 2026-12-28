import { readFileSync } from "node:fs";
import { createBoardTokenCodec, TOKEN_PROTOCOL } from "./board-tokens.js";
import type { BoardTokenCodec, CandidateObservation } from "./board-tokens.js";
import { loadEditedDaughter, ORIGINAL_ASSETS, readOriginalAsset } from "./daughter-model.js";
import type { DaughterModel } from "./daughter-model.js";
import { WeightEditor, originalLayout, weightHash } from "./weight-editor.js";
import type { TensorChange } from "./weight-editor.js";

export const COLUMNS = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const);
export type Column = typeof COLUMNS[number];
export type ColumnHeights = readonly [number, number, number, number, number, number, number, number, number, number];
export type GeometryVersion = "column-heights-v1" | "geometry-evaluator-v1";
export const GEOMETRY_SPEC = Object.freeze({ width: 128, ballast: 2 ** 20, tolerance: 0.001,
  bits: 0, prefixes: 10, flags: 20, heights: 30, clears: 40, terminal: 41,
  bumpiness: 42, inputClears: 50, inputTerminal: 51, ballastDimension: 60,
  firstHeightReadout: 76, scoreScale: 64, terminalPenalty: 4096,
  coefficients: Object.freeze({ lines: 8, occupied: 4, aggregateHeight: -4.5, bumpiness: -0.3 }) });

interface GeometryManifestBase {
  readonly parentSha256: string;
  readonly originalSha256: string;
  readonly weightsSha256: string;
  readonly inferenceSha256: string;
  readonly metadataSha256: string;
  readonly codec: "half-row-v1";
  readonly heightReadout: "ten-log-probability-margins-v1";
  readonly spec: typeof GEOMETRY_SPEC;
  readonly changedValues: number;
  readonly totalValues: number;
  readonly tensors: readonly TensorChange[];
}
export type GeometryManifest = GeometryManifestBase & (
  | { readonly version: "column-heights-v1"; readonly scoreReadout: null }
  | { readonly version: "geometry-evaluator-v1"; readonly scoreReadout: "scaled-geometry-margin-v1" }
);
export interface GeometryArtifact { readonly weights: Uint8Array; readonly manifest: GeometryManifest; }
export interface HeightComputer {
  readonly model: DaughterModel;
  readonly codec: BoardTokenCodec;
  heights(observation: CandidateObservation): ColumnHeights;
}

export function geometryDirectory(version: GeometryVersion): URL {
  return new URL(`../../tetris/experiments/${version}/`, import.meta.url);
}

function artifact(editor: WeightEditor, version: GeometryVersion, parentSha256: string): GeometryArtifact {
  const original = readOriginalAsset("weights.bin");
  const weights = editor.bytes();
  const tensors = editor.changes(original);
  const readout = version === "column-heights-v1"
    ? { version, scoreReadout: null } as const
    : { version, scoreReadout: "scaled-geometry-margin-v1" } as const;
  return Object.freeze({ weights, manifest: Object.freeze({ ...readout, parentSha256,
    originalSha256: ORIGINAL_ASSETS["weights.bin"], weightsSha256: weightHash(weights),
    inferenceSha256: ORIGINAL_ASSETS["model.js"], metadataSha256: ORIGINAL_ASSETS["metadata.json"],
    codec: TOKEN_PROTOCOL.version, heightReadout: "ten-log-probability-margins-v1",
    spec: GEOMETRY_SPEC, changedValues: tensors.reduce((sum, t) => sum + t.changed, 0),
    totalValues: original.length / 4, tensors }) });
}

/** Hand-compiled circuit. No data fitting, optimizer, or inference-side features. */
export function buildHeightWeights(): GeometryArtifact {
  const editor = new WeightEditor(readOriginalAsset("weights.bin"), originalLayout());
  const s = GEOMETRY_SPEC;
  const norm = s.ballast / Math.sqrt(s.width);
  editor.zero("input.meaning");
  editor.zero("output.meaning");
  for (let token = 0; token <= TOKEN_PROTOCOL.query; token++) {
    if (token === 1) continue;
    editor.zeroColumn("input.word", token);
    editor.set("input.word", s.ballastDimension, token, s.ballast);
  }
  for (const [bank, start] of [[2, 0], [34, 5]] as const) {
    for (let value = 0; value < 32; value++) for (let bit = 0; bit < 5; bit++) {
      editor.set("input.word", start + bit, bank + value, (value >>> bit) & 1);
    }
  }
  for (const layer of [0, 1]) {
    for (const head of [0, 1]) for (const matrix of ["q", "k", "v", "o"]) editor.zero(`layers.${layer}.heads.${head}.${matrix}`);
    editor.zero(`layers.${layer}.first`);
    editor.zero(`layers.${layer}.second`);
  }
  // Position tables are shared across layers by head index. Head 0 supplies
  // causal uniform prefixes; head 1 selects exactly the twenty row-end tokens.
  editor.zero("position.0");
  for (let then = 0; then < 128; then++) {
    editor.set("position.1", 43, then, then >= 2 && then <= 40 && then % 2 === 0 ? 0 : -1000);
  }
  for (const column of COLUMNS) {
    editor.set("layers.0.heads.0.v", column, s.bits + column, norm);
    editor.set("layers.0.heads.0.o", s.prefixes + column, column, 44);
    // At a row end the smallest nonzero prefix is 44/41 > 1.
    // ReLU(s) - ReLU(s-1) is its occupancy indicator.
    editor.set("layers.0.first", 2 * column, s.prefixes + column, norm);
    editor.set("layers.0.first", 2 * column + 1, s.prefixes + column, norm);
    editor.set("layers.0.first", 2 * column + 1, s.ballastDimension, -1 / Math.sqrt(s.width));
    editor.set("layers.0.second", s.flags + column, 2 * column, 1);
    editor.set("layers.0.second", s.flags + column, 2 * column + 1, -1);
    editor.set("layers.1.heads.1.v", column, s.flags + column, norm);
    editor.set("layers.1.heads.1.o", s.heights + column, column, 20);
    for (const [offset, sign] of [[0, 1], [1, -1]] as const) {
      const token = s.firstHeightReadout + 2 * column + offset;
      editor.zeroColumn("output.word", token);
      editor.set("output.word", s.heights + column, token, sign * norm / 2);
      editor.set("bias", 43, token, 0);
    }
  }
  return artifact(editor, "column-heights-v1", ORIGINAL_ASSETS["weights.bin"]);
}

/** Add a scalar evaluator on a copy; the height artifact remains independent. */
export function buildEvaluatorWeights(): GeometryArtifact {
  const heights = buildHeightWeights();
  const editor = new WeightEditor(heights.weights, originalLayout());
  const s = GEOMETRY_SPEC;
  const norm = s.ballast / Math.sqrt(s.width);
  for (let lines = 0; lines <= 4; lines++) editor.set("input.word", s.inputClears, TOKEN_PROTOCOL.clearStart + lines, lines);
  editor.set("input.word", s.inputTerminal, TOKEN_PROTOCOL.terminal, 1);
  for (const [input, output, value] of [[s.inputClears, s.clears, 10], [s.inputTerminal, s.terminal, 11]] as const) {
    editor.set("layers.0.heads.0.v", value, input, norm);
    editor.set("layers.0.heads.0.o", output, value, 44);
  }
  for (let column = 0; column < 9; column++) {
    // |a-b| = ReLU(a-b) + ReLU(b-a).
    for (const [offset, sign] of [[0, 1], [1, -1]] as const) {
      const hidden = 2 * column + offset;
      editor.set("layers.1.first", hidden, s.heights + column, sign * norm);
      editor.set("layers.1.first", hidden, s.heights + column + 1, -sign * norm);
      editor.set("layers.1.second", s.bumpiness, hidden, 1);
    }
  }
  for (const [token, sign] of [[74, 1], [75, -1]] as const) {
    editor.zeroColumn("output.word", token);
    editor.set("bias", 43, token, 0);
    const scale = sign * norm / (2 * s.scoreScale);
    for (const column of COLUMNS) {
      // At final position 43, 44 * mean(input bits) is occupied count.
      editor.set("output.word", s.prefixes + column, token, scale * s.coefficients.occupied);
      editor.set("output.word", s.heights + column, token, scale * s.coefficients.aggregateHeight);
    }
    editor.set("output.word", s.clears, token, scale * s.coefficients.lines);
    editor.set("output.word", s.terminal, token, -scale * s.terminalPenalty);
    editor.set("output.word", s.bumpiness, token, scale * s.coefficients.bumpiness);
  }
  return artifact(editor, "geometry-evaluator-v1", heights.manifest.weightsSha256);
}

export function loadGeometryModel(version: GeometryVersion, directory = geometryDirectory(version)): DaughterModel {
  const raw: unknown = JSON.parse(readFileSync(new URL("manifest.json", directory), "utf8"));
  const expected = (version === "column-heights-v1" ? buildHeightWeights() : buildEvaluatorWeights()).manifest;
  if (typeof raw !== "object" || raw === null || !("version" in raw) || raw.version !== version
    || !("weightsSha256" in raw) || raw.weightsSha256 !== expected.weightsSha256) throw new Error("Geometry manifest does not match deterministic construction");
  return loadEditedDaughter(readFileSync(new URL("weights.bin", directory)), expected.weightsSha256);
}

export function logMargin(probabilities: Float32Array, positiveIndex: number): number {
  const positive = probabilities[positiveIndex];
  const negative = probabilities[positiveIndex + 1];
  if (positive === undefined || negative === undefined || !Number.isFinite(positive) || !Number.isFinite(negative)) throw new Error("Readout log probabilities must be finite");
  return positive - negative;
}

export function readColumnHeights(probabilities: Float32Array): ColumnHeights {
  const height = (column: Column): number => logMargin(probabilities, GEOMETRY_SPEC.firstHeightReadout + 2 * column);
  return Object.freeze([height(0), height(1), height(2), height(3), height(4), height(5), height(6), height(7), height(8), height(9)]);
}

export function createHeightComputer(model: DaughterModel = loadGeometryModel("column-heights-v1")): HeightComputer {
  const codec = createBoardTokenCodec(model.vocabulary);
  return Object.freeze({ model, codec, heights(observation: CandidateObservation): ColumnHeights {
    const context = model.context();
    context.write(codec.encodeCandidate(observation));
    return readColumnHeights(context.logProbs());
  } });
}
