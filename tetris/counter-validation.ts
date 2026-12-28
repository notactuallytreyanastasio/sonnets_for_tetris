import { createBoard } from "./board.js";
import type { CandidateObservation } from "./board-tokens.js";
import { loadEditedDaughter, loadOriginalDaughter } from "./daughter-model.js";
import { COUNTER_SPEC, buildCounterWeights, createOccupancyCounter } from "./occupancy-counter.js";
import type { CounterArtifact, CounterManifest } from "./occupancy-counter.js";
import { nextRandom } from "./random.js";
import { WeightEditor, originalLayout, weightHash } from "./weight-editor.js";

interface CounterCase extends CandidateObservation {
  readonly id: string;
  readonly group: string;
}
export interface CounterMeasurement extends CounterCase {
  readonly expected: number;
  readonly observed: number;
  readonly absoluteError: number;
}
export interface ErrorSummary {
  readonly cases: number;
  readonly maxAbsoluteError: number;
  readonly meanAbsoluteError: number;
  readonly roundedCorrect: number;
  readonly withinTolerance: number;
}
export interface CounterControl {
  readonly name: string;
  readonly measurements: readonly CounterMeasurement[];
}
export interface CounterValidationReport {
  readonly version: "occupancy-validation-v1";
  readonly manifest: CounterManifest;
  readonly runtime: string;
  readonly tolerance: number;
  readonly passed: boolean;
  readonly summary: ErrorSummary;
  readonly groups: Readonly<Record<string, ErrorSummary>>;
  readonly controls: readonly CounterControl[];
  readonly measurements: readonly CounterMeasurement[];
}

/** Independent reference used only for verification, never inference/scoring. */
export function referenceOccupiedCells(observation: CandidateObservation): number {
  return observation.board.reduce((sum, row) => sum + row.toString(2).split("1").length - 1, 0);
}

export function counterCases(): readonly CounterCase[] {
  const cases: CounterCase[] = [];
  function add(id: string, group: string, rows: readonly number[]): void {
    cases.push(Object.freeze({ id, group, board: createBoard(rows), linesCleared: 0, terminal: false }));
  }
  for (let count = 0; count <= 200; count++) {
    const rows = Array<number>(20).fill(0);
    for (let i = 0; i < count; i++) {
      const y = Math.floor(i / 10);
      rows[y] = (rows[y] ?? 0) | (1 << (i % 10));
    }
    add(`top-${count}`, "all-totals-top", rows);
    add(`bottom-${count}`, "all-totals-bottom", [...rows].reverse());
  }
  for (let i = 0; i < 200; i++) {
    const rows = Array<number>(20).fill(0);
    rows[Math.floor(i / 10)] = 1 << (i % 10);
    add(`single-${i}`, "single-cell-positions", rows);
  }
  for (let mask = 0; mask < 1024; mask++) add(`row-${mask}`, "all-row-patterns", Array<number>(20).fill(mask));
  let rng = 20261224;
  for (let sample = 0; sample < 128; sample++) {
    const rows = Array.from({ length: 20 }, () => {
      const [next, value] = nextRandom(rng); rng = next; return Math.floor(value * 1024);
    });
    add(`random-${sample}`, "seeded-random", rows);
  }
  for (const linesCleared of [0, 1, 2, 3, 4] as const) for (const terminal of [false, true]) {
    cases.push(Object.freeze({ id: `metadata-${linesCleared}-${terminal}`, group: "framing-invariance",
      board: createBoard(Array.from({ length: 20 }, (_, y) => y % 2 === 0 ? 341 : 682)), linesCleared, terminal }));
  }
  return Object.freeze(cases);
}

function summarize(measurements: readonly CounterMeasurement[]): ErrorSummary {
  return Object.freeze({ cases: measurements.length,
    maxAbsoluteError: Math.max(...measurements.map(m => m.absoluteError)),
    meanAbsoluteError: measurements.reduce((sum, m) => sum + m.absoluteError, 0) / measurements.length,
    roundedCorrect: measurements.filter(m => Math.round(m.observed) === m.expected).length,
    withinTolerance: measurements.filter(m => m.absoluteError < COUNTER_SPEC.tolerance).length });
}

export function validateCounter(artifact: CounterArtifact = buildCounterWeights()): CounterValidationReport {
  const counter = createOccupancyCounter(loadEditedDaughter(artifact.weights, artifact.manifest.weightsSha256));
  function measure(cases: readonly CounterCase[], count: (input: CandidateObservation) => number): readonly CounterMeasurement[] {
    return Object.freeze(cases.map(input => {
      const expected = referenceOccupiedCells(input);
      const observed = count(input);
      return Object.freeze({ ...input, expected, observed, absoluteError: Math.abs(expected - observed) });
    }));
  }
  const cases = counterCases();
  const measurements = measure(cases, counter.count);
  const groups: Record<string, ErrorSummary> = {};
  for (const group of new Set(cases.map(c => c.group))) groups[group] = summarize(measurements.filter(m => m.group === group));
  const controlCases = cases.filter(c => ["top-1", "top-25", "top-100", "top-200"].includes(c.id));
  const original = createOccupancyCounter(loadOriginalDaughter());
  const controls: CounterControl[] = [Object.freeze({ name: "original-weights", measurements: measure(controlCases, original.count) })];
  for (const name of ["no-accumulator", "no-count-embeddings", "no-readout"] as const) {
    const editor = new WeightEditor(artifact.weights, originalLayout());
    if (name === "no-accumulator") editor.zero("layers.0.heads.0.v");
    else if (name === "no-count-embeddings") for (let token = 2; token <= 65; token++) editor.set("input.word", 0, token, 0);
    else { editor.zeroColumn("output.word", 74); editor.zeroColumn("output.word", 75); }
    const weights = editor.bytes();
    const ablated = createOccupancyCounter(loadEditedDaughter(weights, weightHash(weights)));
    controls.push(Object.freeze({ name, measurements: measure(controlCases, ablated.count) }));
  }
  const summary = summarize(measurements);
  const ablationsWork = controls.filter(c => c.name !== "original-weights")
    .every(c => c.measurements.every(m => Math.abs(m.observed) < COUNTER_SPEC.tolerance && m.absoluteError >= 1));
  return Object.freeze({ version: "occupancy-validation-v1", manifest: artifact.manifest, runtime: process.version,
    tolerance: COUNTER_SPEC.tolerance, passed: summary.withinTolerance === cases.length && summary.roundedCorrect === cases.length && ablationsWork,
    summary, groups: Object.freeze(groups), controls: Object.freeze(controls), measurements });
}
