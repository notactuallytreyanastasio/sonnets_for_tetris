import { clearedLines, createBoardTokenCodec } from "./board-tokens.js";
import type { BoardTokenCodec, CandidateObservation } from "./board-tokens.js";
import { buildEvaluatorWeights, loadGeometryModel, logMargin, readColumnHeights } from "./column-heights.js";
import type { ColumnHeights } from "./column-heights.js";
import { loadOriginalDaughter, ORIGINAL_ASSETS } from "./daughter-model.js";
import type { DaughterContext, DaughterModel } from "./daughter-model.js";
import { evaluateObservations } from "./edited-policy.js";
import type { Placement, Placements } from "./placements.js";
import { continuationLikelihoods, generateVerse } from "./poetry.js";
import type { Verse } from "./poetry.js";
import type { PolicyFactory } from "./policies.js";
import type { Board, PlayingState } from "./types.js";

export const DUET_SPEC = Object.freeze({ version: "poetry-feedback-v1", scoreDenominator: 640,
  scoreTolerance: 0.0001, heightTolerance: 0.001, verseCharacters: 28, memoryCharacters: 14,
  temperature: 0.85, opening: "今夜的風",
  heightWords: Object.freeze(Array.from("空草花葉枝木春風雨秋霜雪冬山月星雲夜天光日")) });
export type PoetryMode = "coupled" | "unconditioned";
export interface DuetModels { readonly geometry: DaughterModel; readonly poet: DaughterModel; readonly codec: BoardTokenCodec; }
export interface PoetryMemory { readonly version: 1; readonly turn: number; readonly rng: number; readonly previousVerse: string; }
export interface GeometryReadout { readonly score: number; readonly heights: ColumnHeights; }
export interface ScoredPlacement extends GeometryReadout {
  readonly placement: Placement;
  readonly key: number;
  readonly skyline: string;
}
export type ScoredPlacements = readonly [ScoredPlacement, ...ScoredPlacement[]];
export interface EvaluatedTurn { readonly skyline: string; readonly choices: ScoredPlacements; readonly best: ScoredPlacements; }
export interface PoetryPreference { readonly id: string; readonly skyline: string; readonly meanLogProbability: number; }
export interface DuetDecision {
  readonly version: "poetry-feedback-v1";
  readonly mode: PoetryMode;
  readonly turn: number;
  readonly memoryBefore: PoetryMemory;
  readonly memoryAfter: PoetryMemory;
  readonly boardBefore: Board;
  readonly boardAfter: Board;
  readonly skyline: string;
  readonly verse: Verse;
  readonly placementId: string;
  readonly geometryKey: number;
  readonly geometryScore: number;
  readonly firstTiedId: string;
  readonly totalLines: number;
  readonly linesCleared: number;
  readonly terminal: boolean;
  readonly candidates: number;
  readonly preferences: readonly PoetryPreference[];
}
export interface DuetObservation {
  readonly policySeed: number;
  readonly state: PlayingState;
  readonly evaluation: EvaluatedTurn;
  readonly decision: DuetDecision;
}

export function loadDuetModels(): DuetModels {
  const geometry = loadGeometryModel("geometry-evaluator-v1");
  const poet = loadOriginalDaughter();
  if (geometry.vocabulary.join("") !== poet.vocabulary.join("")) throw new Error("Duet vocabularies differ");
  for (const word of [...DUET_SPEC.heightWords, ...Array.from(DUET_SPEC.opening)]) {
    if (!poet.vocabulary.includes(word)) throw new Error("Skyline alphabet outside poet vocabulary");
  }
  return Object.freeze({ geometry, poet, codec: createBoardTokenCodec(geometry.vocabulary) });
}

export function createPoetryMemory(seed: number): PoetryMemory {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("Poetry seed must be uint32");
  return Object.freeze({ version: 1, turn: 0, rng: seed, previousVerse: "" });
}

/** The installed rational formula has spacing 1/640. Reject off-grid outputs. */
export function geometryScoreKey(score: number): number {
  const key = Math.round(score * DUET_SPEC.scoreDenominator);
  if (!Number.isFinite(score) || !Number.isSafeInteger(key)
    || Math.abs(score - key / DUET_SPEC.scoreDenominator) > DUET_SPEC.scoreTolerance) throw new Error("Geometry output is off its declared score lattice");
  return key === 0 ? 0 : key; // Canonicalize IEEE signed zero for serialization and strict audits.
}

/** Read measured model heights; no board-feature calculation occurs here. */
export function skylineWords(heights: ColumnHeights): string {
  return heights.map(height => {
    const integer = Math.round(height);
    const word = DUET_SPEC.heightWords[integer];
    if (!Number.isFinite(height) || Math.abs(height - integer) > DUET_SPEC.heightTolerance || word === undefined) throw new Error("Invalid model height for skyline");
    return word;
  }).join("");
}

function observation(placement: Placement): CandidateObservation {
  return { board: placement.result.board, linesCleared: clearedLines(placement.linesCleared), terminal: placement.result.phase === "game-over" };
}

export function evaluateDuetTurn(models: DuetModels, state: PlayingState, placements: Placements): EvaluatedTurn {
  const outputs = evaluateObservations(models.geometry, models.codec,
    [{ board: state.board, linesCleared: 0, terminal: false }, ...placements.map(observation)],
    probabilities => Object.freeze({ score: logMargin(probabilities, 74), heights: readColumnHeights(probabilities) }));
  const current = outputs[0];
  if (current === undefined) throw new Error("Missing current-board readout");
  const scored = placements.map((placement, index) => {
    const output = outputs[index + 1];
    if (output === undefined) throw new Error("Missing placement readout");
    return Object.freeze({ ...output, placement, key: geometryScoreKey(output.score), skyline: skylineWords(output.heights) });
  });
  const [first, ...rest] = scored;
  if (first === undefined) throw new Error("No scored placements");
  const choices: ScoredPlacements = Object.freeze([first, ...rest]);
  const maximum = Math.max(...scored.map(choice => choice.key));
  const [best, ...ties] = scored.filter(choice => choice.key === maximum);
  if (best === undefined) throw new Error("Missing maximum");
  const bestChoices: ScoredPlacements = Object.freeze([best, ...ties]);
  return Object.freeze({ skyline: skylineWords(current.heights), choices, best: bestChoices });
}

export function poetryPrompt(skyline: string, previousVerse: string, mode: PoetryMode): string {
  if (Array.from(skyline).length !== 10 || Array.from(skyline).some(word => !DUET_SPEC.heightWords.includes(word))) throw new Error("Invalid skyline prompt");
  const memory = Array.from(previousVerse).slice(-DUET_SPEC.memoryCharacters).join("");
  const condition = mode === "coupled" ? skyline : DUET_SPEC.heightWords[0]?.repeat(10);
  if (condition === undefined) throw new Error("Missing empty skyline token");
  return `~${memory}\n${condition}\n${DUET_SPEC.opening}`;
}

export function rankPoetryChoices(models: DuetModels, context: DaughterContext, choices: ScoredPlacements): {
  readonly selected: ScoredPlacement; readonly preferences: readonly PoetryPreference[];
} {
  const scores = continuationLikelihoods(context, models.poet.vocabulary, choices.map(choice => choice.skyline));
  let selected = choices[0];
  let maximum = -Infinity;
  const preferences = choices.map((choice, index) => {
    const value = scores[index];
    if (value === undefined) throw new Error("Missing poetry preference");
    if (value > maximum) { maximum = value; selected = choice; }
    return Object.freeze({ id: choice.placement.id, skyline: choice.skyline, meanLogProbability: value });
  });
  return Object.freeze({ selected, preferences: Object.freeze(preferences) });
}

/** Explicit memory transition: identical state, memory and models reproduce it. */
export function decideDuet(models: DuetModels, memory: PoetryMemory, state: PlayingState,
  evaluation: EvaluatedTurn, mode: PoetryMode = "coupled"): DuetDecision {
  if (memory.turn !== state.piecesLocked) throw new Error("Poetry memory does not match game turn");
  const prompt = poetryPrompt(evaluation.skyline, memory.previousVerse, mode);
  const generated = generateVerse(models.poet, prompt, { characters: DUET_SPEC.verseCharacters,
    temperature: DUET_SPEC.temperature, seed: memory.rng });
  const ranked = rankPoetryChoices(models, generated.context, evaluation.best);
  const selected = ranked.selected;
  return Object.freeze({ version: DUET_SPEC.version, mode, turn: memory.turn,
    memoryBefore: memory, memoryAfter: Object.freeze({ version: 1, turn: memory.turn + 1,
      rng: generated.verse.rngAfter, previousVerse: generated.verse.text }),
    boardBefore: state.board, boardAfter: selected.placement.result.board, skyline: evaluation.skyline,
    verse: generated.verse, placementId: selected.placement.id, geometryKey: selected.key,
    geometryScore: selected.score, firstTiedId: evaluation.best[0].placement.id,
    totalLines: selected.placement.result.lines, linesCleared: selected.placement.linesCleared,
    terminal: selected.placement.result.phase === "game-over", candidates: evaluation.choices.length,
    preferences: ranked.preferences });
}

function provenance(): Readonly<Record<string, string | number | boolean>> {
  return Object.freeze({ geometrySha256: buildEvaluatorWeights().manifest.weightsSha256,
    poetSha256: ORIGINAL_ASSETS["weights.bin"], inferenceSha256: ORIGINAL_ASSETS["model.js"],
    version: DUET_SPEC.version, scoreReadout: "nearest-1-over-640-v1", skylineAlphabet: DUET_SPEC.heightWords.join(""),
    verseCharacters: DUET_SPEC.verseCharacters, temperature: DUET_SPEC.temperature, runtime: process.version });
}

export function createLatticePolicy(models: DuetModels = loadDuetModels()): PolicyFactory {
  return Object.freeze({ name: "daughter-lattice-v1", description: "Existing geometry weights; round to declared score lattice; first tied move",
    provenance: provenance(), create: () => ({ choose: (state, placements) => evaluateDuetTurn(models, state, placements).best[0].placement.id }) } satisfies PolicyFactory);
}

export function createDuetPolicy(options: { readonly mode?: PoetryMode; readonly models?: DuetModels;
  readonly onDecision?: (observation: DuetObservation) => void } = {}): PolicyFactory {
  const models = options.models ?? loadDuetModels();
  const mode = options.mode ?? "coupled";
  return Object.freeze({ name: mode === "coupled" ? "daughter-poetry-v1" : "daughter-poetry-unconditioned-v1",
    description: "Geometry-score ties resolved by original Daughter likelihood of skyline characters after a generated verse",
    provenance: Object.freeze({ ...provenance(), conditioning: mode }),
    create(seed) {
      let memory = createPoetryMemory(seed);
      return { choose(state, placements): string {
        const evaluation = evaluateDuetTurn(models, state, placements);
        const decision = decideDuet(models, memory, state, evaluation, mode);
        memory = decision.memoryAfter;
        options.onDecision?.(Object.freeze({ policySeed: seed, state, evaluation, decision }));
        return decision.placementId;
      } };
    },
  } satisfies PolicyFactory);
}
