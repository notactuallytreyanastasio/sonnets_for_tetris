import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { cpus, platform, arch } from "node:os";
import { runBenchmark } from "./benchmark.js";
import { createDuetPolicy, createLatticePolicy, DUET_SPEC, loadDuetModels } from "./duet.js";
import type { DuetDecision, DuetObservation } from "./duet.js";
import { auditDuetObservation, DUET_TRIAL, poetryInterventions } from "./duet-validation.js";
import { verifyBenchmarkReplay } from "./performance-validation.js";

try {
  const output = new URL("../../tetris/benchmarks/poetry-feedback-v1.json", import.meta.url);
  const checkpoint = new URL("../../tetris/benchmarks/poetry-feedback-games-v1.jsonl", import.meta.url);
  if (existsSync(output) || existsSync(checkpoint)) throw new Error("Trial output already exists; archive it explicitly before a repeat");
  const models = loadDuetModels();
  writeFileSync(checkpoint, JSON.stringify({ event: "trial-start", spec: DUET_SPEC, trial: DUET_TRIAL }) + "\n", { flag: "wx" });
  let pending: DuetObservation[] = [];
  const fixtures: DuetObservation[] = [];
  const frames: DuetDecision[] = [];
  let auditedCandidates = 0;
  let changedFromFirst = 0;
  let tiedTurns = 0;
  const benchmark = await runBenchmark(DUET_TRIAL, [createLatticePolicy(models), createDuetPolicy({ models,
    onDecision(observation) { pending.push(observation); }
  })], ({ policy, game }) => {
    appendFileSync(checkpoint, JSON.stringify({ event: "game-complete-before-audit", policy, game, decisions: pending.map(o => o.decision) }) + "\n");
    for (const observation of pending) {
      auditedCandidates += auditDuetObservation(observation);
      const decision = observation.decision;
      if (decision.preferences.length > 1) {
        tiedTurns++;
        if (fixtures.length < DUET_TRIAL.interventionLimit && new Set(decision.preferences.map(p => p.skyline)).size > 1) fixtures.push(observation);
      }
      if (decision.placementId !== decision.firstTiedId) changedFromFirst++;
      if (game.seed === DUET_TRIAL.seeds[0]) frames.push(decision);
    }
    pending = [];
    console.error(`${policy} seed ${game.seed}: ${game.pieces} pieces, ${game.lines} lines, ${(game.selectionMs / game.pieces).toFixed(1)} ms/selection`);
  });
  const replayedTurns = verifyBenchmarkReplay(benchmark);
  const interventions = fixtures.map(fixture => poetryInterventions(models, fixture));
  const causal = { boards: interventions.length, blackoutChangedVerses: interventions.filter(i => i.blackout.changedVerse).length,
    blackoutChangedChoices: interventions.filter(i => i.blackout.changedChoice).length,
    verseInterventions: interventions.reduce((sum, i) => sum + i.alternatives.length, 0),
    verseChangedChoices: interventions.reduce((sum, i) => sum + i.alternatives.filter(a => a.changedChoice).length, 0) };
  const report = { version: DUET_SPEC.version, spec: DUET_SPEC, trial: DUET_TRIAL,
    machine: { runtime: process.version, platform: platform(), arch: arch(), cpu: cpus()[0]?.model ?? "unknown" },
    audit: { replayedTurns, auditedCandidates, tiedTurns, changedFromFirst }, causal, benchmark, interventions, frames };
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ audit: report.audit, causal, policies: benchmark.policies.map(p => ({ name: p.name, summary: p.summary })) }, null, 2));
} catch (error: unknown) { console.error(error); process.exitCode = 1; }
