import assert from "node:assert/strict";
import test from "node:test";
import { createBoard } from "../board.js";
import { createBoardTokenCodec } from "../board-tokens.js";
import { buildEvaluatorWeights, buildHeightWeights, GEOMETRY_SPEC, loadGeometryModel } from "../column-heights.js";
import { loadEditedDaughter, loadOriginalDaughter, readOriginalAsset } from "../daughter-model.js";
import { observationScore } from "../daughter-policy.js";
import { scoreObservations } from "../edited-policy.js";
import { featureCases, measureFeatures, referenceHeights } from "../feature-validation.js";
import { weightHash } from "../weight-editor.js";

const heights = buildHeightWeights();
const evaluator = buildEvaluatorWeights();
const model = loadEditedDaughter(evaluator.weights, evaluator.manifest.weightsSha256);
const codec = createBoardTokenCodec(model.vocabulary);
const cases = featureCases().filter(c => ["top-0", "top-200", "single-0", "single-199", "skyline-0-true", "skyline-0-false", "skyline-1-true"].includes(c.id)
  || c.group === "framing-invariance");

test("analytic artifacts are deterministic separate copies of pinned original weights", () => {
  const before = readOriginalAsset("weights.bin");
  assert.equal(heights.manifest.weightsSha256, buildHeightWeights().manifest.weightsSha256);
  assert.equal(evaluator.manifest.weightsSha256, buildEvaluatorWeights().manifest.weightsSha256);
  assert.notEqual(heights.manifest.weightsSha256, evaluator.manifest.weightsSha256);
  assert.equal(evaluator.manifest.parentSha256, heights.manifest.weightsSha256);
  assert.equal(weightHash(before), heights.manifest.originalSha256);
  const first = heights.weights[0];
  assert.ok(first !== undefined);
  const copy = buildHeightWeights();
  copy.weights[0] = first ^ 255;
  assert.equal(weightHash(heights.weights), heights.manifest.weightsSha256);
  assert.deepEqual(readOriginalAsset("weights.bin"), before);
});

test("heights include covered holes and use leftmost bit zero", () => {
  const board = createBoard([1, ...Array<number>(18).fill(0), 512]);
  assert.deepEqual(referenceHeights({ board, linesCleared: 0, terminal: false }), [20, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  for (const artifact of [heights, evaluator]) {
    const loaded = loadEditedDaughter(artifact.weights, artifact.manifest.weightsSha256);
    const measured = measureFeatures(loaded, cases, artifact.manifest.version === "geometry-evaluator-v1");
    assert.ok(measured.every(m => m.maxHeightError < GEOMETRY_SPEC.tolerance && (m.scoreError === null || m.scoreError < GEOMETRY_SPEC.tolerance)));
  }
});

test("prefix reuse exactly preserves scores, input order, and duplicate observations", () => {
  const observations = [...cases, ...cases.slice(0, 2)].reverse();
  const expected = observations.map(c => observationScore(model, codec, c));
  assert.deepEqual(scoreObservations(model, codec, observations), expected);
  assert.deepEqual(scoreObservations(model, codec, []), []);
  const original = loadOriginalDaughter();
  const originalCodec = createBoardTokenCodec(original.vocabulary);
  assert.deepEqual(scoreObservations(original, originalCodec, cases.slice(0, 4)), cases.slice(0, 4).map(c => observationScore(original, originalCodec, c)));
});

test("forked contexts are independent, retain probabilities and enforce inherited length", () => {
  const context = model.context();
  const first = cases[0]; const last = cases.at(-1);
  assert.ok(first !== undefined && last !== undefined);
  const prompt = Array.from(codec.encodeCandidate(first));
  context.write(prompt.slice(0, 10).join(""));
  const prefixProbabilities = context.logProbs();
  const child = context.fork();
  child.write(prompt.slice(10).join(""));
  assert.deepEqual(context.logProbs(), prefixProbabilities);
  const fresh = model.context(); fresh.write(prompt.join(""));
  assert.deepEqual(child.logProbs(), fresh.logProbs());
  assert.deepEqual(child.fork().logProbs(), child.logProbs());
  assert.throws(() => context.fork().write(prompt[0]?.repeat(119) ?? ""), /context window/);
});

test("geometry loaders reject an incompatible artifact directory", () => {
  assert.throws(() => loadGeometryModel("column-heights-v1", new URL("../../../tetris/experiments/occupancy-v1/", import.meta.url)), /manifest/);
});
