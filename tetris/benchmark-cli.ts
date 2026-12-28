import { parseArgs } from "node:util";
import { runBenchmark } from "./benchmark.js";
import { BASELINE_POLICIES } from "./policies.js";
import { createOriginalDaughterPolicy } from "./daughter-policy.js";
import { createEditedDaughterPolicy } from "./edited-policy.js";

const HELP = `Usage: npm run benchmark -- [options]

  --seeds LIST       comma-separated game seeds (default 0,1,2,3,4)
  --pieces N         piece cap per game (default 200)
  --policy-seed N    independent policy RNG seed (default 0)
  --policies LIST    random,heuristic,daughter-original,daughter-geometry-v1
                    (default random,heuristic)
  --trace            include replayable action paths in JSON
  --json             print the complete report as JSON
  --help             show this help

No automatic gravity between actions. Capped runs are not top-outs.
Build once and run node dist/tetris/benchmark-cli.js for clean JSON output.
`;

function unsigned(text: string): number {
  if (!/^\d+$/.test(text)) throw new Error(`Expected an unsigned integer: ${JSON.stringify(text)}`);
  const value = Number(text);
  if (!Number.isSafeInteger(value)) throw new Error("Integer is too large");
  return value;
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: {
    seeds: { type: "string", default: "0,1,2,3,4" }, pieces: { type: "string", default: "200" },
    "policy-seed": { type: "string", default: "0" }, policies: { type: "string", default: "random,heuristic" },
    trace: { type: "boolean" }, json: { type: "boolean" }, help: { type: "boolean" },
  } });
  if (values.help) { console.log(HELP); return; }
  if (values.trace && !values.json) throw new Error("--trace requires --json");
  const policies = values.policies.split(",").map(name => {
    if (name.trim() === "daughter-original") return createOriginalDaughterPolicy();
    if (name.trim() === "daughter-geometry-v1") return createEditedDaughterPolicy();
    const policy = BASELINE_POLICIES.find(candidate => candidate.name === name.trim());
    if (policy === undefined) throw new Error(`Unknown policy: ${JSON.stringify(name)}`);
    return policy;
  });
  const report = await runBenchmark({ seeds: values.seeds.split(",").map(seed => unsigned(seed.trim())),
    pieceLimit: unsigned(values.pieces), policySeed: unsigned(values["policy-seed"]), trace: values.trace ?? false }, policies);
  if (values.json) { console.log(JSON.stringify(report, null, 2)); return; }
  console.log(`Tetris placement benchmark — seeds ${report.config.seeds.join(",")}; cap ${report.config.pieceLimit} pieces`);
  console.log("policy             mean lines  mean pieces  top-outs  capped  enum ms/move  policy ms/move");
  for (const policy of report.policies) {
    const s = policy.summary;
    console.log(`${policy.name.padEnd(18)} ${s.meanLines.toFixed(1).padStart(10)} ${s.meanPieces.toFixed(1).padStart(12)} ${String(s.topOuts).padStart(9)} ${String(s.cappedGames).padStart(7)} ${s.meanEnumerationMs.toFixed(3).padStart(13)} ${s.meanSelectionMs.toFixed(3).padStart(15)}`);
  }
  console.log("No automatic gravity. Capped games may have survived longer; timings vary by machine/run.");
}

try { await main(); }
catch (error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : "";
  console.error(`benchmark: ${message}${cause}`);
  process.exitCode = 1;
}
