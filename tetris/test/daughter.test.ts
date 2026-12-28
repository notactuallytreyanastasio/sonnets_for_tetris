import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import {
  TOKEN_PROTOCOL, ORIGINAL_ASSETS, createBoard, createBoardTokenCodec, createGame,
  createOriginalDaughterPolicy, daughterScore, enumeratePlacements, loadOriginalDaughter, runBenchmark,
} from "../index.js";
import type { DaughterModel } from "../index.js";

const model = loadOriginalDaughter();
const codec = createBoardTokenCodec(model.vocabulary);

test("all 1024 row masks round-trip at all 20 positions", () => {
  for (let row = 0; row < 1024; row++) {
    const board = createBoard(Array<number>(20).fill(row));
    const encoded = codec.encodeBoard(board);
    assert.equal(Array.from(encoded).length, 40);
    assert.deepEqual(codec.decodeBoard(encoded), board);
  }
  const board = createBoard(Array.from({ length: 20 }, (_, i) => (1 << (i % 10))));
  assert.deepEqual(codec.decodeBoard(codec.encodeBoard(board)), board);
  const first = Array.from(codec.encodeBoard(board));
  assert.equal(first[0], model.vocabulary[3]); // bit zero: left half value 1
  assert.equal(first[1], model.vocabulary[34]);
});

test("candidate framing round-trips and never includes reserved readout/unknown tokens", () => {
  for (const linesCleared of [0, 1, 2, 3, 4] as const) for (const terminal of [false, true]) {
    const observation = { board: createBoard(Array<number>(20).fill(341)), linesCleared, terminal };
    const encoded = codec.encodeCandidate(observation);
    assert.equal(Array.from(encoded).length, 44);
    assert.deepEqual(codec.decodeCandidate(encoded), observation);
    for (const index of [1, TOKEN_PROTOCOL.positive, TOKEN_PROTOCOL.negative]) {
      const token = model.vocabulary[index];
      assert.ok(token !== undefined);
      assert.equal(encoded.includes(token), false);
    }
  }
});

test("codec rejects truncated, unknown, swapped-bank, and invalid framing tokens", () => {
  const board = codec.encodeBoard(createBoard());
  const tokens = Array.from(board);
  assert.throws(() => codec.decodeBoard(board.slice(1)));
  assert.throws(() => codec.decodeBoard("?" + board.slice(1)));
  assert.throws(() => codec.decodeBoard(tokens.slice(0, 2).reverse().join("") + tokens.slice(2).join("")));
  const prompt = codec.encodeCandidate({ board: createBoard(), linesCleared: 0, terminal: false });
  for (const position of [0, 41, 42, 43]) {
    const altered = Array.from(prompt);
    altered[position] = "~";
    if (position === 0) altered[position] = "?";
    assert.throws(() => codec.decodeCandidate(altered.join("")));
  }
  assert.throws(() => createBoardTokenCodec(["a", "a"]));
});

test("typed model bridge exactly matches original JS loader probabilities", () => {
  const prompt = codec.encodeCandidate({ board: createBoard(), linesCleared: 0, terminal: false });
  const original = new URL("../../../daughter/lib.mjs", import.meta.url).href;
  const code = `import { load } from ${JSON.stringify(original)}; const c = load().model.context(); c.write(process.argv[1]); console.log(JSON.stringify(Array.from(c.logProbs())));`;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", code, prompt], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const expected: unknown = JSON.parse(result.stdout);
  const context = model.context();
  context.write(prompt);
  assert.deepEqual(Array.from(context.logProbs()), expected);
  assert.throws(() => model.context().logProbs(), /Write input/);
  assert.throws(() => model.context().write("A"), /Unknown input/);
  assert.throws(() => model.context().write("~".repeat(129)), /context window/);
});

test("asset loader refuses changes to weights, inference code, or metadata", () => {
  const path = mkdtempSync(join(tmpdir(), "daughter-original-"));
  const directory = pathToFileURL(path + "/");
  try {
    for (const name of Object.keys(ORIGINAL_ASSETS)) {
      writeFileSync(new URL(name, directory), readFileSync(new URL(`../../../daughter/${name}`, import.meta.url)));
    }
    for (const name of Object.keys(ORIGINAL_ASSETS)) {
      const file = new URL(name, directory);
      const original = readFileSync(file);
      writeFileSync(file, "changed");
      assert.throws(() => loadOriginalDaughter(directory), /checksum mismatch/);
      writeFileSync(file, original);
    }
  } finally { rmSync(path, { recursive: true, force: true }); }
});

test("readout is precisely the probability margin and rejects nonfinite values", () => {
  const placement = enumeratePlacements(createGame(42))[0];
  const context = model.context();
  context.write(codec.encodeCandidate({ board: placement.result.board, linesCleared: 0, terminal: false }));
  const probabilities = context.logProbs();
  const positive = probabilities[74];
  const negative = probabilities[75];
  assert.ok(positive !== undefined && negative !== undefined);
  assert.equal(daughterScore(model, codec, placement), positive - negative);
  const invalid: DaughterModel = { vocabulary: model.vocabulary, contextLength: 128,
    context: () => ({ write: () => {}, logProbs: () => new Float32Array(384).fill(-Infinity), fork: () => { throw new Error("Unused"); } }) };
  assert.throws(() => daughterScore(invalid, codec, placement), /must be finite/);
});

test("original policy chooses the highest raw model score with deterministic ties", async () => {
  const state = createGame(42);
  const placements = enumeratePlacements(state);
  const scores = placements.map(placement => daughterScore(model, codec, placement));
  const maximum = Math.max(...scores);
  const expected = placements[scores.indexOf(maximum)];
  assert.ok(expected !== undefined);
  const factory = createOriginalDaughterPolicy();
  assert.equal(await factory.create(0).choose(state, placements), expected.id);
  assert.equal(await factory.create(999).choose(state, placements), expected.id);
  const report = await runBenchmark({ seeds: [42], pieceLimit: 1, policySeed: 0, trace: true }, [factory]);
  assert.equal(report.policies[0]?.games[0]?.trace?.[0]?.placementId, expected.id);
  assert.equal(report.policies[0]?.provenance?.["weightsSha256"], ORIGINAL_ASSETS["weights.bin"]);
});
