import { KINDS } from "./types.js";
import type { PieceKind, PieceSource } from "./types.js";

// Mulberry32. The state is explicit; neither engine nor replay uses Math.random.
export function nextRandom(rng: number): readonly [number, number] {
  const state = (rng + 0x6d2b79f5) >>> 0;
  let value = Math.imul(state ^ (state >>> 15), state | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return [state, ((value ^ (value >>> 14)) >>> 0) / 2 ** 32];
}

function bag(rng: number): PieceSource {
  const queue: PieceKind[] = [...KINDS];
  for (let i = queue.length - 1; i > 0; i--) {
    const [next, value] = nextRandom(rng);
    rng = next;
    const j = Math.floor(value * (i + 1));
    const left = queue[i];
    const right = queue[j];
    if (left === undefined || right === undefined) throw new Error("Invalid shuffle index");
    queue[i] = right;
    queue[j] = left;
  }
  return Object.freeze({ rng, queue: Object.freeze(queue) });
}

export function createSource(seed: number): PieceSource {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError("Seed must be an integer from 0 to 4294967295");
  }
  return bag(seed);
}

export function draw(source: PieceSource): readonly [PieceKind, PieceSource] {
  const [kind, ...rest] = source.queue;
  if (kind === undefined) throw new Error("Piece queue must not be empty");
  const next = rest.length === 0 ? bag(source.rng)
    : Object.freeze({ rng: source.rng, queue: Object.freeze(rest) });
  return [kind, next];
}
