import type { DaughterContext, DaughterModel } from "./daughter-model.js";
import { nextRandom } from "./random.js";

export interface PoetrySettings {
  readonly characters: number;
  readonly temperature: number;
  readonly seed: number;
}
export interface Verse {
  readonly prompt: string;
  readonly text: string;
  readonly tokenIds: readonly number[];
  readonly rngBefore: number;
  readonly rngAfter: number;
  readonly meanLogProbability: number;
}
export interface GeneratedVerse { readonly verse: Verse; readonly context: DaughterContext; }

/** Stable categorical sampling, excluding only the boundary and unknown tokens. */
export function samplePoetryToken(logProbabilities: Float32Array, temperature: number, uniform: number): number {
  if (!Number.isFinite(temperature) || temperature < 0.1 || temperature > 1.6) throw new Error("Temperature must be in [0.1, 1.6]");
  if (!Number.isFinite(uniform) || uniform < 0 || uniform >= 1) throw new Error("Random draw must be in [0, 1)");
  if (logProbabilities.length < 3 || logProbabilities.some(p => Number.isNaN(p) || p === Infinity)) throw new Error("Invalid poetry probabilities");
  let maximum = -Infinity;
  for (const value of logProbabilities.slice(2)) maximum = Math.max(maximum, value);
  if (!Number.isFinite(maximum)) throw new Error("No available poetry token");
  const weights = Array.from(logProbabilities, (value, index) => index < 2 ? 0 : Math.exp((value - maximum) / temperature));
  const total = weights.reduce((sum, value) => sum + value, 0);
  let draw = uniform * total;
  let lastPositive = 2;
  for (const [index, weight] of weights.entries()) {
    if (weight === 0) continue;
    lastPositive = index;
    draw -= weight;
    if (draw < 0) return index;
  }
  return lastPositive; // Floating-point accumulation at the upper edge only.
}

export function generateVerse(model: DaughterModel, prompt: string, settings: PoetrySettings): GeneratedVerse {
  if (!Number.isInteger(settings.characters) || settings.characters < 1 || settings.characters > 64) throw new Error("Verse length must be in [1, 64]");
  if (!Number.isInteger(settings.seed) || settings.seed < 0 || settings.seed > 0xffffffff) throw new Error("Poetry seed must be uint32");
  if (Array.from(prompt).length + settings.characters > model.contextLength) throw new Error("Verse exceeds context window");
  const context = model.context();
  context.write(prompt);
  let rng = settings.seed;
  let text = "";
  let totalLogProbability = 0;
  const tokenIds: number[] = [];
  for (let i = 0; i < settings.characters; i++) {
    const probabilities = context.logProbs();
    const [next, uniform] = nextRandom(rng);
    rng = next;
    const tokenId = samplePoetryToken(probabilities, settings.temperature, uniform);
    const token = model.vocabulary[tokenId];
    const probability = probabilities[tokenId];
    if (token === undefined || probability === undefined || !Number.isFinite(probability)) throw new Error("Invalid sampled token");
    text += token;
    tokenIds.push(tokenId);
    totalLogProbability += probability;
    context.write(token);
  }
  return Object.freeze({ verse: Object.freeze({ prompt, text, tokenIds: Object.freeze(tokenIds),
    rngBefore: settings.seed, rngAfter: rng, meanLogProbability: totalLogProbability / settings.characters }), context });
}

/** Log likelihood of each text continuation, sharing identical token prefixes. */
export function continuationLikelihoods(context: DaughterContext, vocabulary: readonly string[], texts: readonly string[]): readonly number[] {
  interface Branch { readonly children: Map<number, Branch>; readonly ends: number[]; }
  const branch = (): Branch => ({ children: new Map(), ends: [] });
  const root = branch();
  for (const [index, text] of texts.entries()) {
    const symbols = Array.from(text);
    if (symbols.length === 0) throw new Error("Continuation must not be empty");
    let node = root;
    for (const symbol of symbols) {
      const id = vocabulary.indexOf(symbol);
      if (id < 0) throw new Error("Unknown continuation token");
      let child = node.children.get(id);
      if (child === undefined) { child = branch(); node.children.set(id, child); }
      node = child;
    }
    node.ends.push(index);
  }
  const scores = new Map<number, number>();
  function visit(node: Branch, parent: DaughterContext, sum: number, length: number): void {
    for (const index of node.ends) scores.set(index, sum / length);
    if (node.children.size === 0) return;
    const logp = parent.logProbs();
    for (const [id, child] of node.children) {
      const value = logp[id]; const token = vocabulary[id];
      if (value === undefined || token === undefined || !Number.isFinite(value)) throw new Error("Nonfinite continuation likelihood");
      const next = parent.fork(); next.write(token);
      visit(child, next, sum + value, length + 1);
    }
  }
  visit(root, context, 0, 0);
  return Object.freeze(texts.map((_text, index) => {
    const score = scores.get(index);
    if (score === undefined) throw new Error("Missing continuation likelihood");
    return score;
  }));
}
