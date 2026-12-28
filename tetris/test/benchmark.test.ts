import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  BASELINE_POLICIES, boardFeatures, createBoard, createGame, heuristicPolicy,
  randomPolicy, runBenchmark, step,
} from "../index.js";
import type { BenchmarkConfig, GameResult, GameState, PolicyFactory } from "../index.js";

const config: BenchmarkConfig = { seeds: [0, 42], pieceLimit: 8, policySeed: 123, trace: true };

function deterministic(game: GameResult): Omit<GameResult, "enumerationMs" | "selectionMs" | "selectionCpuMs" | "elapsedMs"> {
  const { enumerationMs: _enumeration, selectionMs: _selection, selectionCpuMs: _cpu, elapsedMs: _elapsed, ...rest } = game;
  return rest;
}

test("baseline features count column heights, buried empty cells, and adjacent roughness", () => {
  const rows = Array<number>(20).fill(0);
  rows[17] = 1;
  rows[19] = 3;
  assert.deepEqual(boardFeatures(createBoard(rows)), { aggregateHeight: 4, maxHeight: 3, holes: 1, bumpiness: 3 });
  assert.deepEqual(boardFeatures(createBoard()), { aggregateHeight: 0, maxHeight: 0, holes: 0, bumpiness: 0 });
});

test("paired seeds, repeatable gameplay, independent policy randomness, and replayable traces", async () => {
  const first = await runBenchmark(config, BASELINE_POLICIES);
  const second = await runBenchmark(config, [...BASELINE_POLICIES].reverse());
  for (const result of first.policies) {
    const repeated = second.policies.find(policy => policy.name === result.name);
    assert.ok(repeated !== undefined);
    assert.deepEqual(result.games.map(deterministic), repeated.games.map(deterministic));
    assert.deepEqual(result.games.map(game => game.seed), config.seeds);
    assert.equal(result.summary.cappedGames, 2);
    assert.equal(result.summary.topOuts, 0);
    for (const game of result.games) {
      assert.equal(game.endReason, "piece-limit");
      assert.equal(game.pieces, 8);
      assert.ok(game.trace !== null);
      assert.equal(game.trace.length, 8);
      let state: GameState = createGame(game.seed);
      for (const turn of game.trace) {
        const previous: GameState = state;
        state = turn.actions.reduce<GameState>(step, state);
        assert.equal(state.piecesLocked, previous.piecesLocked + 1);
        assert.equal(state.lines - previous.lines, turn.linesCleared);
      }
      assert.deepEqual(state, game.finalState);
      assert.ok(game.enumerationMs >= 0 && Number.isFinite(game.enumerationMs));
      assert.ok(game.selectionMs >= 0 && Number.isFinite(game.selectionMs));
      assert.ok(game.selectionCpuMs >= 0 && Number.isFinite(game.selectionCpuMs));
      assert.ok(game.elapsedMs >= game.enumerationMs + game.selectionMs);
      const peer = first.policies.find(policy => policy.name !== result.name)?.games.find(other => other.seed === game.seed);
      assert.ok(peer !== undefined && peer.trace !== null);
      assert.deepEqual(game.trace.map(turn => turn.placementId.split(":")[0]), peer.trace.map(turn => turn.placementId.split(":")[0]));
    }
  }
});

test("top-out on the cap boundary is still a top-out; summaries retain censoring", async () => {
  const factory: PolicyFactory = { name: "straight", description: "Always hard drop in place",
    create: () => ({ choose: async (_state, placements) => placements[0].id }) };
  const initial = await runBenchmark({ ...config, seeds: [0], pieceLimit: 100, trace: false }, [factory]);
  const first = initial.policies[0]?.games[0];
  assert.ok(first !== undefined);
  assert.equal(first.endReason, "top-out");
  assert.equal(first.finalState.phase, "game-over");
  assert.equal(first.trace, null);
  const capped = await runBenchmark({ ...config, seeds: [0], pieceLimit: first.pieces, trace: false }, [factory]);
  assert.equal(capped.policies[0]?.games[0]?.endReason, "top-out");
  assert.equal(capped.policies[0]?.summary.topOuts, 1);
  assert.equal(capped.policies[0]?.summary.cappedGames, 0);
});

test("changing only policy RNG does not change initial game or piece sequence", async () => {
  const a = await runBenchmark({ ...config, seeds: [0], policySeed: 0 }, [randomPolicy]);
  const b = await runBenchmark({ ...config, seeds: [0], policySeed: 999 }, [randomPolicy]);
  const one = a.policies[0]?.games[0];
  const two = b.policies[0]?.games[0];
  assert.ok(one !== undefined && two !== undefined && one.trace !== null && two.trace !== null);
  assert.notDeepEqual(one.trace, two.trace);
  assert.deepEqual(one.finalState.source, two.finalState.source);
});

test("invalid configs and invalid policy selections fail rather than silently falling back", async () => {
  for (const invalid of [
    { ...config, seeds: [] }, { ...config, seeds: [1, 1] }, { ...config, seeds: [-1] },
    { ...config, seeds: [0x100000000] }, { ...config, policySeed: NaN },
    { ...config, pieceLimit: 0 }, { ...config, pieceLimit: 1.5 },
  ]) await assert.rejects(runBenchmark(invalid, BASELINE_POLICIES));
  await assert.rejects(runBenchmark(config, []));
  await assert.rejects(runBenchmark(config, [heuristicPolicy, heuristicPolicy]));
  await assert.rejects(runBenchmark(config, [{ name: "invalid", description: "Invalid selection",
    create: () => ({ choose: () => "not-an-offered-placement" }) }]), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /invalid, seed 0/);
    assert.ok(error.cause instanceof Error);
    assert.match(error.cause.message, /unknown placement/);
    return true;
  });
});

const cli = fileURLToPath(new URL("../benchmark-cli.js", import.meta.url));

test("benchmark CLI emits JSON without diagnostics on stdout and validates arguments", () => {
  const result = spawnSync(process.execPath, [cli, "--seeds", "42", "--pieces", "2", "--json", "--trace"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.doesNotThrow(() => { const report: unknown = JSON.parse(result.stdout); assert.ok(report !== null); });
  assert.match(result.stdout, /"piece-limit"/);
  assert.match(result.stdout, /"placementId"/);
  for (const args of [["--seeds", ""], ["--seeds", "1,1"], ["--pieces", "0"], ["--policies", "missing"], ["--trace"], ["--policy-seed", "4294967296"]]) {
    const bad = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
    assert.equal(bad.status, 1);
    assert.equal(bad.stdout, "");
    assert.match(bad.stderr, /^benchmark:/);
  }
});
