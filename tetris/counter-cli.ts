import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { validateCounter } from "./counter-validation.js";
import { buildCounterWeights, COUNTER_DIRECTORY } from "./occupancy-counter.js";

try {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { help: { type: "boolean" } } });
  if (values.help) console.log("Usage: node dist/tetris/counter-cli.js build|verify\nWrites only tetris/experiments/occupancy-v1/. Original assets remain unchanged.");
  else {
    const command = positionals[0];
    if (positionals.length !== 1 || (command !== "build" && command !== "verify")) throw new Error("Expected build or verify");
    const artifact = buildCounterWeights();
    mkdirSync(COUNTER_DIRECTORY, { recursive: true });
    writeFileSync(new URL("weights.bin", COUNTER_DIRECTORY), artifact.weights);
    writeFileSync(new URL("manifest.json", COUNTER_DIRECTORY), JSON.stringify(artifact.manifest, null, 2) + "\n");
    console.log(`Counter artifact: ${fileURLToPath(COUNTER_DIRECTORY)}`);
    console.log(`Changed ${artifact.manifest.changedValues}/${artifact.manifest.totalValues} float32 values; SHA-256 ${artifact.manifest.weightsSha256}`);
    if (command === "verify") {
      const report = validateCounter(artifact);
      writeFileSync(new URL("validation.json", COUNTER_DIRECTORY), JSON.stringify(report, null, 2) + "\n");
      console.log(JSON.stringify({ passed: report.passed, tolerance: report.tolerance, summary: report.summary }, null, 2));
      if (!report.passed) process.exitCode = 1;
    }
  }
} catch (error: unknown) {
  console.error(`counter: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
