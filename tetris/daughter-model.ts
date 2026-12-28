import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

export const ORIGINAL_ASSETS = Object.freeze({
  "weights.bin": "c5eec640fe2d67322d0d941c1519bc04d019a273829678097e3fc5f20a696142",
  "model.js": "4227405d6e21f3aaa8f99003f6d5ad4eca8a7233937f2b0d31dd586c64cfa72f",
  "metadata.json": "fcde5b42bdcec843b03cc4c2433e658eec12b38cb90418185f98772c1ff6b4c7",
});
export interface DaughterContext {
  write(text: string): void;
  logProbs(): Float32Array;
  /** Independent continuation using the pinned implementation's KV cache. */
  fork(): DaughterContext;
}
export interface DaughterModel {
  readonly vocabulary: readonly string[];
  readonly contextLength: number;
  context(): DaughterContext;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error("Expected a model object");
  return value;
}
function call(target: Record<string, unknown>, name: string, args: readonly unknown[]): unknown {
  const method = target[name];
  if (typeof method !== "function") throw new Error(`Missing model method ${name}`);
  return Reflect.apply(method, target, args);
}

export function readOriginalAsset(name: keyof typeof ORIGINAL_ASSETS,
  directory = new URL("../../daughter/", import.meta.url)): Buffer {
    const bytes = readFileSync(new URL(name, directory));
    if (createHash("sha256").update(bytes).digest("hex") !== ORIGINAL_ASSETS[name]) {
      throw new Error(`Original Daughter checksum mismatch: ${name}`);
    }
    return bytes;
}

/** Load verified original bytes, not a port of the inference implementation. */
export function loadOriginalDaughter(directory = new URL("../../daughter/", import.meta.url)): DaughterModel {
  return initializeDaughter(readOriginalAsset("weights.bin", directory), directory);
}

/** Explicit edited-weight entry point; original inference and metadata stay pinned. */
export function loadEditedDaughter(weights: Uint8Array, expectedSha256: string): DaughterModel {
  const copy = Buffer.from(weights);
  const original = readOriginalAsset("weights.bin");
  if (copy.length !== original.length || createHash("sha256").update(copy).digest("hex") !== expectedSha256) {
    throw new Error("Edited weight size or checksum mismatch");
  }
  for (let offset = 0; offset < copy.length; offset += 4) {
    if (!Number.isFinite(copy.readFloatLE(offset))) throw new Error("Edited weights must be finite float32 values");
  }
  return initializeDaughter(copy, new URL("../../daughter/", import.meta.url));
}

function initializeDaughter(weights: Buffer, directory: URL): DaughterModel {
  const script = readOriginalAsset("model.js", directory).toString("utf8");
  const parsed: unknown = JSON.parse(readOriginalAsset("metadata.json", directory).toString("utf8"));
  const meta = record(parsed);
  const page = meta["page"];
  const config = record(meta["c"]);
  if (typeof page !== "string" || config["period"] !== 128 || config["vocab"] !== 384) throw new Error("Unexpected original model metadata");
  const vocabulary = Object.freeze(Array.from(page));
  if (vocabulary.length !== 384 || new Set(vocabulary).size !== 384) throw new Error("Invalid original vocabulary");
  let ready = false;
  const self = { postMessage(message: unknown): void {
    const reply = record(message);
    if (typeof reply["error"] === "string") throw new Error(reply["error"]);
    if (reply["ready"] === true) ready = true;
  } };
  const sandbox = createContext({ self, metadata: parsed, weights: new Uint8Array(weights).buffer });
  // node:vm is a loading mechanism, not a security sandbox. Hashes pin the code.
  runInContext(script, sandbox, { filename: "daughter/model.js" });
  runInContext("self.onmessage({data: {meta: metadata, bytes: weights}})", sandbox);
  if (!ready) throw new Error("Original Daughter failed to initialize");
  const rawModel: unknown = runInContext("model", sandbox);
  const model = record(rawModel);
  function wrap(raw: Record<string, unknown>, initialWritten: number): DaughterContext {
    let written = initialWritten;
    return Object.freeze({
      fork(): DaughterContext { return wrap(record(call(raw, "fork", [])), written); },
      write(text: string): void {
        const symbols = Array.from(text);
        if (symbols.some(symbol => !vocabulary.includes(symbol))) throw new Error("Unknown input token");
        if (written + symbols.length > 128) throw new Error("Input exceeds original context window");
        call(raw, "write", [text]);
        written += symbols.length;
      },
      logProbs(): Float32Array {
        if (written === 0) throw new Error("Write input before reading probabilities");
        const value = call(raw, "logProbs", []);
        // instanceof fails for typed arrays created in another VM realm.
        if (!ArrayBuffer.isView(value) || Object.prototype.toString.call(value) !== "[object Float32Array]"
          || value.byteLength !== 384 * 4) throw new Error("Invalid model probability vector");
        const output = new Float32Array(value.buffer, value.byteOffset, 384).slice();
        if (output.some(p => Number.isNaN(p) || p === Infinity)) throw new Error("Invalid log probabilities");
        return output;
      },
    });
  }
  return Object.freeze({ vocabulary, contextLength: 128,
    context: (): DaughterContext => wrap(record(call(model, "context", [])), 0) });
}
