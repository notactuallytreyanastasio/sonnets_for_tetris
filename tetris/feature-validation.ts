import { createBoard } from "./board.js";
import type { CandidateObservation } from "./board-tokens.js";
import { buildHeightWeights, createHeightComputer, GEOMETRY_SPEC, logMargin, readColumnHeights } from "./column-heights.js";
import type { ColumnHeights, GeometryArtifact, GeometryManifest } from "./column-heights.js";
import { counterCases, referenceOccupiedCells } from "./counter-validation.js";
import { loadEditedDaughter, loadOriginalDaughter } from "./daughter-model.js";
import type { DaughterModel } from "./daughter-model.js";
import { nextRandom } from "./random.js";
import { WeightEditor, originalLayout, weightHash } from "./weight-editor.js";

export interface FeatureCase extends CandidateObservation { readonly id: string; readonly group: string; }
export interface FeatureMeasurement extends FeatureCase {
  readonly expected: ColumnHeights;
  readonly observed: ColumnHeights;
  readonly maxHeightError: number;
  readonly expectedScore: number | null;
  readonly observedScore: number | null;
  readonly scoreError: number | null;
}
export interface FeatureValidationReport {
  readonly version: "geometry-validation-v1";
  readonly manifest: GeometryManifest;
  readonly runtime: string;
  readonly tolerance: number;
  readonly passed: boolean;
  readonly summary: { readonly cases: number; readonly heightValues: number; readonly roundedCorrect: number;
    readonly maxHeightError: number; readonly maxScoreError: number | null; readonly withinTolerance: number };
  readonly controls: readonly { readonly name: string; readonly measurements: readonly FeatureMeasurement[] }[];
  readonly measurements: readonly FeatureMeasurement[];
}

/** Independent array/string reference, used only by tests and verification. */
export function referenceHeights(observation: CandidateObservation): ColumnHeights {
  const rows = observation.board.map(row => row.toString(2).padStart(10, "0").split("").reverse());
  function height(column: number): number {
    const first = rows.findIndex(row => row[column] === "1");
    return first < 0 ? 0 : 20 - first;
  }
  return Object.freeze([height(0), height(1), height(2), height(3), height(4), height(5), height(6), height(7), height(8), height(9)]);
}
export function referenceGeometryScore(observation: CandidateObservation): number {
  const heights = referenceHeights(observation);
  const aggregate = heights.reduce((sum, height) => sum + height, 0);
  const holes = aggregate - referenceOccupiedCells(observation);
  let bumpiness = 0;
  for (let column = 1; column < 10; column++) {
    const previous = heights[column - 1];
    const current = heights[column];
    if (previous === undefined || current === undefined) throw new Error("Incomplete reference heights");
    bumpiness += Math.abs(current - previous);
  }
  return (8 * observation.linesCleared - 0.5 * aggregate - 4 * holes - 0.3 * bumpiness
    - (observation.terminal ? 4096 : 0)) / 64;
}

export function featureCases(): readonly FeatureCase[] {
  const cases: FeatureCase[] = [...counterCases()];
  let rng = 314159265;
  const random = (): number => { const [next, value] = nextRandom(rng); rng = next; return value; };
  for (let sample = 0; sample < 256; sample++) {
    const heights = Array.from({ length: 10 }, () => Math.floor(random() * 21));
    for (const holes of [false, true]) {
      const rows = Array.from({ length: 20 }, (_, y) => heights.reduce((row, height, x) =>
        row | (height > 0 && y >= 20 - height && (!holes || y === 20 - height || random() < 0.5) ? 1 << x : 0), 0));
      cases.push(Object.freeze({ id: `skyline-${sample}-${holes}`, group: holes ? "skyline-with-holes" : "solid-skyline",
        board: createBoard(rows), linesCleared: 0, terminal: false }));
    }
  }
  return Object.freeze(cases);
}

export function measureFeatures(model: DaughterModel, cases: readonly FeatureCase[], withScore: boolean): readonly FeatureMeasurement[] {
  const computer = createHeightComputer(model);
  return Object.freeze(cases.map(input => {
    const context = model.context();
    context.write(computer.codec.encodeCandidate(input));
    const probabilities = context.logProbs();
    const expected = referenceHeights(input);
    const observed = readColumnHeights(probabilities);
    const expectedScore = withScore ? referenceGeometryScore(input) : null;
    const observedScore = withScore ? logMargin(probabilities, 74) : null;
    return Object.freeze({ ...input, expected, observed,
      maxHeightError: Math.max(...expected.map((height, i) => Math.abs(height - (observed[i] ?? NaN)))),
      expectedScore, observedScore, scoreError: expectedScore === null || observedScore === null ? null : Math.abs(expectedScore - observedScore) });
  }));
}

export function validateFeatures(artifact: GeometryArtifact = buildHeightWeights()): FeatureValidationReport {
  const withScore = artifact.manifest.version === "geometry-evaluator-v1";
  const model = loadEditedDaughter(artifact.weights, artifact.manifest.weightsSha256);
  const cases = featureCases();
  const measurements = measureFeatures(model, cases, withScore);
  const controlCases = cases.filter(c => ["top-1", "top-25", "top-100", "top-200", "skyline-0-true"].includes(c.id));
  const controls = [{ name: "original-weights", measurements: measureFeatures(loadOriginalDaughter(), controlCases, withScore) }];
  for (const name of ["no-prefix-flags", "no-row-reduction", ...(withScore ? ["no-score-readout"] : [])]) {
    const editor = new WeightEditor(artifact.weights, originalLayout());
    if (name === "no-prefix-flags") editor.zero("layers.0.second");
    else if (name === "no-row-reduction") editor.zero("layers.1.heads.1.o");
    else { editor.zeroColumn("output.word", 74); editor.zeroColumn("output.word", 75); }
    const weights = editor.bytes();
    controls.push({ name, measurements: measureFeatures(loadEditedDaughter(weights, weightHash(weights)), controlCases, withScore) });
  }
  const withinTolerance = measurements.filter(m => m.maxHeightError < GEOMETRY_SPEC.tolerance
    && (m.scoreError === null || m.scoreError < GEOMETRY_SPEC.tolerance)).length;
  const roundedCorrect = measurements.reduce((sum, m) => sum + m.expected.filter((h, i) => h === Math.round(m.observed[i] ?? NaN)).length, 0);
  const ablationsWork = controls.filter(c => c.name !== "original-weights").every(c => c.measurements.every(m =>
    c.name === "no-score-readout" ? m.observedScore === 0 && m.scoreError !== null && m.scoreError > 0.001
      : m.observed.every(height => height === 0) && m.maxHeightError >= 1));
  return Object.freeze({ version: "geometry-validation-v1", manifest: artifact.manifest, runtime: process.version,
    tolerance: GEOMETRY_SPEC.tolerance, passed: withinTolerance === cases.length && roundedCorrect === cases.length * 10 && ablationsWork,
    summary: Object.freeze({ cases: cases.length, heightValues: cases.length * 10, roundedCorrect,
      maxHeightError: Math.max(...measurements.map(m => m.maxHeightError)),
      maxScoreError: withScore ? Math.max(...measurements.map(m => m.scoreError ?? Infinity)) : null, withinTolerance }),
    controls: Object.freeze(controls), measurements });
}

