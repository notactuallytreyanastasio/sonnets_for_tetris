import { writeFileSync } from "node:fs";
import { cpus, platform, arch } from "node:os";
import { runBenchmark } from "./benchmark.js";
import { createEditedDaughterPolicy } from "./edited-policy.js";
import { assessPerformance, PERFORMANCE_TARGET } from "./performance-validation.js";
import { heuristicPolicy, randomPolicy } from "./policies.js";

try {
  const target = PERFORMANCE_TARGET;
  const benchmark = await runBenchmark({ seeds: target.seeds, pieceLimit: target.pieceLimit, policySeed: target.policySeed, trace: true },
    [randomPolicy, heuristicPolicy, createEditedDaughterPolicy()], ({ policy, game }) => {
      console.error(`${policy} seed ${game.seed}: ${game.pieces} pieces, ${game.lines} lines, ${(game.selectionMs / game.pieces).toFixed(1)} ms/selection, ${(game.selectionCpuMs / game.pieces).toFixed(1)} ms CPU`);
    });
  const assessment = assessPerformance(benchmark);
  const report = { version: "held-out-performance-v1", target, assessment,
    timing: "wall-and-process-cpu-v1",
    machine: { runtime: process.version, platform: platform(), arch: arch(), cpu: cpus()[0]?.model ?? "unknown" }, benchmark };
  writeFileSync(new URL("../../tetris/benchmarks/geometry-held-out-v1.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ assessment, policies: benchmark.policies.map(p => ({ name: p.name, summary: p.summary })) }, null, 2));
  if (!assessment.passed) process.exitCode = 1;
} catch (error: unknown) {
  console.error(error);
  process.exitCode = 1;
}
