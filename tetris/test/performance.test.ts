import assert from "node:assert/strict";
import test from "node:test";
import { runBenchmark } from "../benchmark.js";
import type { BenchmarkReport } from "../benchmark.js";
import { assessPerformance, PERFORMANCE_TARGET, verifyBenchmarkReplay } from "../performance-validation.js";
import { randomPolicy } from "../policies.js";

test("independent report replay rejects changed clears, final states and missing traces", async () => {
  const report = await runBenchmark({ seeds: [0], pieceLimit: 3, policySeed: 0, trace: true }, [randomPolicy]);
  assert.equal(verifyBenchmarkReplay(report), 3);
  const policy = report.policies[0]; const game = policy?.games[0];
  assert.ok(policy !== undefined && game !== undefined && game.trace !== null);
  assert.ok(game.endReason === "piece-limit");
  const trace = game.trace;
  const altered: BenchmarkReport = { ...report, policies: [{ ...policy, games: [{ ...game,
    trace: trace.map((turn, i) => i === 0 ? { ...turn, linesCleared: turn.linesCleared + 1 } : turn) }] }] };
  assert.throws(() => verifyBenchmarkReplay(altered));
  assert.throws(() => verifyBenchmarkReplay({ ...report, policies: [{ ...policy, games: [{ ...game, trace: null }] }] }), /requires traces/);
  assert.throws(() => verifyBenchmarkReplay({ ...report, policies: [{ ...policy, games: [{ ...game,
    finalState: { ...game.finalState, score: game.score + 1 } }] }] }));
});

test("acceptance checks reject a development seed set before interpreting its scores", async () => {
  const factories = [randomPolicy, { ...randomPolicy, name: "heuristic" }, { ...randomPolicy, name: "daughter-geometry-v1" }];
  const development = await runBenchmark({ seeds: [0], pieceLimit: 3, policySeed: 0, trace: true }, factories);
  assert.throws(() => assessPerformance(development));
  assert.deepEqual(PERFORMANCE_TARGET.seeds, Array.from({ length: 20 }, (_, i) => 1000 + i));
  assert.ok(Object.isFrozen(PERFORMANCE_TARGET) && Object.isFrozen(PERFORMANCE_TARGET.seeds));
});
