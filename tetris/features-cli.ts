import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { buildEvaluatorWeights, buildHeightWeights, geometryDirectory } from "./column-heights.js";
import { validateFeatures } from "./feature-validation.js";

try {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [kind, command] = positionals;
  if (positionals.length !== 2 || (kind !== "heights" && kind !== "evaluator") || (command !== "build" && command !== "verify")) {
    throw new Error("Usage: features-cli.js heights|evaluator build|verify");
  }
  const artifact = kind === "heights" ? buildHeightWeights() : buildEvaluatorWeights();
  const directory = geometryDirectory(artifact.manifest.version);
  mkdirSync(directory, { recursive: true });
  writeFileSync(new URL("weights.bin", directory), artifact.weights);
  writeFileSync(new URL("manifest.json", directory), JSON.stringify(artifact.manifest, null, 2) + "\n");
  console.log(`${artifact.manifest.version}: ${artifact.manifest.weightsSha256}; ${artifact.manifest.changedValues}/${artifact.manifest.totalValues} values changed`);
  if (command === "verify") {
    const report = validateFeatures(artifact);
    writeFileSync(new URL("validation.json", directory), JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify({ passed: report.passed, summary: report.summary }, null, 2));
    if (!report.passed) process.exitCode = 1;
  }
} catch (error: unknown) {
  console.error(`features: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
