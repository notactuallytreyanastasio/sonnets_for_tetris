import assert from "node:assert/strict";
import { clearedLines } from "./board-tokens.js";
import { DUET_SPEC, decideDuet, geometryScoreKey, poetryPrompt, rankPoetryChoices, skylineWords } from "./duet.js";
import type { DuetModels, DuetObservation } from "./duet.js";
import { referenceGeometryScore, referenceHeights } from "./feature-validation.js";
import { generateVerse } from "./poetry.js";

export const DUET_TRIAL = Object.freeze({ seeds: Object.freeze([2000, 2001, 2002, 2003, 2004]),
  pieceLimit: 500, policySeed: 0, trace: true, interventionLimit: 32,
  alternateSeedOffsets: Object.freeze([1, 17, 999]) });

/** Runs outside timed policy selection. The independent formula never chooses a move. */
export function auditDuetObservation(observation: DuetObservation): number {
  const { state, evaluation, decision } = observation;
  assert.equal(evaluation.skyline, skylineWords(referenceHeights({ board: state.board, linesCleared: 0, terminal: false })));
  for (const choice of evaluation.choices) {
    const input = { board: choice.placement.result.board, linesCleared: clearedLines(choice.placement.linesCleared), terminal: choice.placement.result.phase === "game-over" };
    assert.equal(choice.key, geometryScoreKey(referenceGeometryScore(input)));
    assert.equal(choice.skyline, skylineWords(referenceHeights(input)));
  }
  assert.equal(decision.geometryKey, Math.max(...evaluation.choices.map(choice => choice.key)));
  assert.ok(evaluation.best.some(choice => choice.placement.id === decision.placementId));
  return evaluation.choices.length;
}

/** Fixed board and candidate set: intervene only on the generated verse's sampling seed. */
export function poetryInterventions(models: DuetModels, observation: DuetObservation) {
  const { state, evaluation, decision } = observation;
  const blackout = decideDuet(models, decision.memoryBefore, state, evaluation, "unconditioned");
  const prompt = poetryPrompt(evaluation.skyline, decision.memoryBefore.previousVerse, "coupled");
  const alternatives = DUET_TRIAL.alternateSeedOffsets.map(offset => {
    const generated = generateVerse(models.poet, prompt, { characters: DUET_SPEC.verseCharacters,
      temperature: DUET_SPEC.temperature, seed: (decision.memoryBefore.rng + offset) >>> 0 });
    const ranked = rankPoetryChoices(models, generated.context, evaluation.best);
    return Object.freeze({ offset, verse: generated.verse, placementId: ranked.selected.placement.id,
      changedChoice: ranked.selected.placement.id !== decision.placementId, preferences: ranked.preferences });
  });
  return Object.freeze({ policySeed: observation.policySeed, turn: decision.turn, board: state.board,
    skyline: evaluation.skyline, original: { verse: decision.verse, placementId: decision.placementId, preferences: decision.preferences },
    blackout: { verse: blackout.verse, placementId: blackout.placementId,
      changedVerse: blackout.verse.text !== decision.verse.text, changedChoice: blackout.placementId !== decision.placementId },
    alternatives: Object.freeze(alternatives) });
}
