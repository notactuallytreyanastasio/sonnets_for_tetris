import assert from "node:assert/strict";
import test from "node:test";
import { createGame } from "../engine.js";
import { enumeratePlacements } from "../placements.js";
import { createPoetryMemory, decideDuet, evaluateDuetTurn, geometryScoreKey, loadDuetModels, poetryPrompt } from "../duet.js";
import { auditDuetObservation, poetryInterventions } from "../duet-validation.js";
import { continuationLikelihoods, generateVerse, samplePoetryToken } from "../poetry.js";

const models = loadDuetModels();
test("categorical sampler excludes boundary tokens and rejects invalid distributions", () => {
  const values = new Float32Array([100, 100, -Infinity, -1, -2]);
  assert.equal(samplePoetryToken(values, 1, 0), 3);
  assert.equal(samplePoetryToken(values, 1, 0.999999), 4);
  for (const temperature of [0, NaN, Infinity, 2]) assert.throws(() => samplePoetryToken(values, temperature, 0.5));
  for (const draw of [-1, 1, NaN]) assert.throws(() => samplePoetryToken(values, 1, draw));
  assert.throws(() => samplePoetryToken(new Float32Array([0, 0, -Infinity]), 1, 0.5));
  assert.throws(() => samplePoetryToken(new Float32Array([0, 0, NaN]), 1, 0.5));
});
test("seeded verse reproduces text, RNG transition and the complete continuation context", () => {
  const settings = { characters: 12, temperature: 0.85, seed: 42 };
  const one = generateVerse(models.poet, "~今夜的風", settings);
  const two = generateVerse(models.poet, "~今夜的風", settings);
  assert.deepEqual(one.verse, two.verse);
  assert.equal(Array.from(one.verse.text).length, 12);
  const fresh = models.poet.context(); fresh.write(one.verse.prompt + one.verse.text);
  assert.deepEqual(one.context.logProbs(), fresh.logProbs());
  assert.throws(() => generateVerse(models.poet, "~".repeat(128), settings));
  assert.throws(() => generateVerse(models.poet, "~", { ...settings, seed: -1 }));
});
test("continuation trie equals independent likelihoods and leaves its parent untouched", () => {
  const context = models.poet.context(); context.write("~今夜的風");
  const before = context.logProbs();
  const texts = ["空草花", "空草", "花花", "空草花"];
  const expected = texts.map(text => {
    const child = context.fork(); let sum = 0;
    for (const token of text) {
      const p = child.logProbs()[models.poet.vocabulary.indexOf(token)]; assert.ok(p !== undefined);
      sum += p; child.write(token);
    }
    return sum / Array.from(text).length;
  });
  assert.deepEqual(continuationLikelihoods(context, models.poet.vocabulary, texts), expected);
  assert.deepEqual(context.logProbs(), before);
  assert.throws(() => continuationLikelihoods(context, models.poet.vocabulary, [""]));
  assert.throws(() => continuationLikelihoods(context, models.poet.vocabulary, ["🧱"]));
});
test("score lattice refuses off-grid values and poetry memory keeps a bounded context", () => {
  assert.equal(geometryScoreKey(-17 / 640 + 0.000004), -17);
  assert.equal(geometryScoreKey(-0.0000001), 0);
  assert.equal(geometryScoreKey(-0), 0);
  assert.throws(() => geometryScoreKey(0.0007));
  assert.throws(() => geometryScoreKey(NaN));
  const prompt = poetryPrompt("空".repeat(10), "花".repeat(100), "coupled");
  assert.equal(Array.from(prompt).length, 31);
  assert.throws(() => poetryPrompt("空", "", "coupled"));
  assert.throws(() => createPoetryMemory(-1));
});
test("real-model decisions preserve primary scores and replay their explicit memory transition", () => {
  const state = createGame(42);
  const evaluation = evaluateDuetTurn(models, state, enumeratePlacements(state));
  const memory = createPoetryMemory(42);
  const decision = decideDuet(models, memory, state, evaluation);
  assert.deepEqual(decision, decideDuet(models, memory, state, evaluation));
  assert.equal(decision.memoryAfter.turn, 1);
  assert.equal(decision.memoryAfter.previousVerse, decision.verse.text);
  assert.ok(auditDuetObservation({ policySeed: 42, state, evaluation, decision }) > 0);
  assert.throws(() => decideDuet(models, decision.memoryAfter, state, evaluation));
  const interventions = poetryInterventions(models, { policySeed: 42, state, evaluation, decision });
  assert.ok(interventions.alternatives.every(a => evaluation.best.some(c => c.placement.id === a.placementId)));
});
