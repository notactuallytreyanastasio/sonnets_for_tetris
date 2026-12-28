import assert from "node:assert/strict";
import test from "node:test";
import { createBoard } from "../board.js";
import { loadEditedDaughter, readOriginalAsset } from "../daughter-model.js";
import { buildCounterWeights, COUNTER_SPEC, createOccupancyCounter } from "../occupancy-counter.js";
import { counterCases, referenceOccupiedCells } from "../counter-validation.js";
import { WeightEditor, originalLayout, weightHash } from "../weight-editor.js";

const artifact = buildCounterWeights();
const counter = createOccupancyCounter(loadEditedDaughter(artifact.weights, artifact.manifest.weightsSha256));

test("counter compilation is deterministic, finite, and leaves original bytes intact", () => {
  const original = readOriginalAsset("weights.bin");
  assert.deepEqual(buildCounterWeights(), artifact);
  assert.equal(weightHash(original), artifact.manifest.originalSha256);
  assert.notEqual(artifact.manifest.weightsSha256, artifact.manifest.originalSha256);
  assert.equal(artifact.weights.length, original.length);
  assert.equal(artifact.manifest.changedValues, artifact.manifest.tensors.reduce((n, t) => n + t.changed, 0));
  assert.throws(() => loadEditedDaughter(artifact.weights, artifact.manifest.originalSha256), /checksum/);
  const invalid = Buffer.from(artifact.weights); invalid.writeFloatLE(NaN, 0);
  assert.throws(() => loadEditedDaughter(invalid, weightHash(invalid)), /finite/);
});

test("every total from 0 to 200 is read from unchanged model inference within tolerance", () => {
  for (const input of counterCases().filter(c => c.group === "all-totals-top")) {
    const expected = referenceOccupiedCells(input);
    const observed = counter.count(input);
    assert.ok(Math.abs(observed - expected) < COUNTER_SPEC.tolerance, `${input.id}: ${observed}`);
    assert.equal(Math.round(observed), expected);
  }
});

test("metadata tokens and spatial rearrangement do not change the count", () => {
  const rows = [1023, 0, 341, 1, ...Array<number>(16).fill(0)];
  for (const board of [createBoard(rows), createBoard([...rows].reverse())]) {
    for (const linesCleared of [0, 1, 2, 3, 4] as const) for (const terminal of [false, true]) {
      assert.ok(Math.abs(counter.count({ board, linesCleared, terminal }) - 16) < COUNTER_SPEC.tolerance);
    }
  }
});

test("removing the accumulator or output readout destroys counting", () => {
  for (const ablation of ["accumulator", "readout"] as const) {
    const editor = new WeightEditor(artifact.weights, originalLayout());
    if (ablation === "accumulator") editor.zero("layers.0.heads.0.v");
    else { editor.zeroColumn("output.word", 74); editor.zeroColumn("output.word", 75); }
    const weights = editor.bytes();
    const ablated = createOccupancyCounter(loadEditedDaughter(weights, weightHash(weights)));
    assert.equal(ablated.count({ board: createBoard(Array<number>(20).fill(1023)), linesCleared: 0, terminal: false }), 0);
  }
});

test("weight editing checks matrix indices and owns a copy", () => {
  const original = readOriginalAsset("weights.bin");
  const before = Buffer.from(original);
  const editor = new WeightEditor(original, originalLayout());
  assert.throws(() => editor.set("input.word", 128, 0, 1), /index/);
  assert.throws(() => editor.set("input.word", 0, 384, 1), /index/);
  assert.throws(() => editor.set("input.word", 0, 0, Infinity), /finite/);
  assert.throws(() => editor.zero("missing"), /Unknown tensor/);
  editor.zero("input.word");
  assert.deepEqual(original, before);
});
