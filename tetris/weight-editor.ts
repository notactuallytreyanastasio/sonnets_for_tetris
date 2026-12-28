import { createHash } from "node:crypto";
import { readOriginalAsset } from "./daughter-model.js";

export interface TensorLayout {
  readonly name: string;
  readonly rows: number;
  readonly columns: number;
  readonly offset: number;
}
export interface TensorChange {
  readonly name: string;
  readonly values: number;
  readonly changed: number;
}

function isArray(value: unknown): value is readonly unknown[] { return Array.isArray(value); }
function positiveInteger(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new Error("Invalid tensor dimension");
  return value;
}
export function originalLayout(): readonly TensorLayout[] {
  const raw: unknown = JSON.parse(readOriginalAsset("metadata.json").toString("utf8"));
  if (typeof raw !== "object" || raw === null || !("weights" in raw) || !isArray(raw.weights)) throw new Error("Missing tensor layout");
  let offset = 0;
  const names = new Set<string>();
  const tensors = raw.weights.map(entry => {
    if (!isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string" || !isArray(entry[1]) || entry[1].length !== 2) throw new Error("Invalid tensor layout");
    const name = entry[0];
    if (names.has(name)) throw new Error("Duplicate tensor name");
    names.add(name);
    const rows = positiveInteger(entry[1][0]);
    const columns = positiveInteger(entry[1][1]);
    const tensor = Object.freeze({ name, rows, columns, offset });
    offset += rows * columns * 4;
    return tensor;
  });
  if (offset !== readOriginalAsset("weights.bin").length) throw new Error("Tensor layout does not match weights");
  return Object.freeze(tensors);
}

export function weightHash(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Bounds-checked, little-endian editing of a private copy. No file writes. */
export class WeightEditor {
  readonly #bytes: Buffer;
  readonly #layout: readonly TensorLayout[];
  constructor(source: Uint8Array, layout: readonly TensorLayout[]) {
    this.#bytes = Buffer.from(source);
    this.#layout = layout;
  }
  #tensor(name: string): TensorLayout {
    const tensor = this.#layout.find(t => t.name === name);
    if (tensor === undefined) throw new Error(`Unknown tensor: ${name}`);
    return tensor;
  }
  set(name: string, row: number, column: number, value: number): void {
    const t = this.#tensor(name);
    if (!Number.isInteger(row) || !Number.isInteger(column) || row < 0 || row >= t.rows || column < 0 || column >= t.columns) throw new Error(`Invalid index in ${name}`);
    if (!Number.isFinite(Math.fround(value))) throw new Error("Weight must be finite float32");
    this.#bytes.writeFloatLE(value, t.offset + 4 * (row * t.columns + column));
  }
  zero(name: string): void {
    const t = this.#tensor(name);
    this.#bytes.fill(0, t.offset, t.offset + t.rows * t.columns * 4);
  }
  zeroColumn(name: string, column: number): void {
    const t = this.#tensor(name);
    for (let row = 0; row < t.rows; row++) this.set(name, row, column, 0);
  }
  bytes(): Uint8Array { return Uint8Array.from(this.#bytes); }
  changes(original: Uint8Array): readonly TensorChange[] {
    const before = Buffer.from(original);
    if (before.length !== this.#bytes.length) throw new Error("Cannot compare different weight layouts");
    return Object.freeze(this.#layout.map(t => {
      const values = t.rows * t.columns;
      let changed = 0;
      for (let i = 0; i < values; i++) {
        const offset = t.offset + i * 4;
        if (before.readUInt32LE(offset) !== this.#bytes.readUInt32LE(offset)) changed++;
      }
      return Object.freeze({ name: t.name, values, changed });
    }));
  }
}
