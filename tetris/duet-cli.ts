import { runBenchmark } from "./benchmark.js";
import { createDuetPolicy } from "./duet.js";

try {
  const args = process.argv.slice(2);
  let seed = 42;
  let pieceLimit = 20;
  let json = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json") json = true;
    else if (arg === "--seed" || arg === "--pieces") {
      const value = Number(args[++i]);
      if (!Number.isSafeInteger(value) || value < (arg === "--seed" ? 0 : 1) || value > (arg === "--seed" ? 0xffffffff : 10000)) throw new Error(`Invalid ${arg}`);
      if (arg === "--seed") seed = value; else pieceLimit = value;
    } else throw new Error("Usage: npm run duet -- [--seed 42] [--pieces 20] [--json]");
  }
  const policy = createDuetPolicy({ onDecision({ decision }) {
    if (json) console.log(JSON.stringify(decision));
    else {
      const board = decision.boardAfter.map(row => "│" + Array.from({ length: 10 }, (_, x) => (row & (1 << x)) === 0 ? "· " : "██").join("") + "│").join("\n");
      console.log(`\n${board}\nturn ${decision.turn + 1} · lines ${decision.totalLines} · ${decision.preferences.length} tied moves\n${decision.skyline}\n${decision.verse.text}\nchosen ${decision.placementId}${decision.placementId === decision.firstTiedId ? "" : " · poetry changed the tie-break"}`);
    }
  } });
  const report = await runBenchmark({ seeds: [seed], pieceLimit, policySeed: 0, trace: true }, [policy]);
  console.error(JSON.stringify(report.policies[0]?.summary));
} catch (error: unknown) { console.error(error); process.exitCode = 1; }
