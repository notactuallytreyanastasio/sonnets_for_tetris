import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { zipFiles } from "./zip.js";
import type { ArchiveFile } from "./zip.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = join(root, "releases");
const hash = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const read = (path: string): Buffer => readFileSync(join(root, path));
const runnerName = "sonnets-for-tetris.mjs";
const archiveName = "sonnets-for-tetris-portable.zip";
function tree(directory: string): readonly string[] {
  return readdirSync(join(root, directory), { withFileTypes: true }).flatMap(entry => {
    if (entry.name.startsWith(".")) return [];
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory() ? tree(path) : entry.isFile() ? [path] : [];
  }).sort();
}
const guide = read("START-HERE.md").toString("utf8");

try {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== "--runner-only")) throw new Error("Usage: npm run package -- [--runner-only]");
  const runtimePaths = readdirSync(join(root, "dist/tetris")).filter(name => name.endsWith(".js")
    && (!name.endsWith("-cli.js") || name === "live-cli.js") && name !== "portable-runner.js" && name !== "zip.js")
    .map(name => `dist/tetris/${name}`);
  const assets = ["daughter/model.js", "daughter/metadata.json", "daughter/weights.bin",
    "tetris/experiments/geometry-evaluator-v1/weights.bin", "tetris/experiments/geometry-evaluator-v1/manifest.json"];
  const files = [...runtimePaths, ...assets].sort().map(path => { const bytes = read(path); return { path, sha256: hash(bytes), base64: bytes.toString("base64") }; });
  const packageBytes = Buffer.from('{"type":"module"}\n');
  files.push({ path: "package.json", sha256: hash(packageBytes), base64: packageBytes.toString("base64") });
  const payload = gzipSync(Buffer.from(JSON.stringify({ version: 1, files })), { level: 9 });
  let bootstrap = read("dist/tetris/portable-runner.js").toString("utf8");
  for (const [marker, replacement] of [["__SONNETS_PAYLOAD__", payload.toString("base64")], ["__SONNETS_PAYLOAD_SHA256__", hash(payload)]]) {
    if (marker === undefined || replacement === undefined || bootstrap.split(marker).length !== 2) throw new Error("Invalid bootstrap marker");
    bootstrap = bootstrap.replace(marker, replacement);
  }
  const runner = Buffer.from("#!/usr/bin/env node\n" + bootstrap);
  mkdirSync(output, { recursive: true }); writeFileSync(join(output, runnerName), runner); chmodSync(join(output, runnerName), 0o755);
  writeFileSync(join(output, "START-HERE.md"), guide);
  if (!args.includes("--runner-only")) {
    const paths = ["README.md", "CLAUDE.md", "package.json", "package-lock.json", "tsconfig.json", "poem", "setup.sh", "setup-translator.sh",
      ".deciduous/graph.json", ".deciduous/config.toml", ...tree("daughter"), ...tree("tetris"), ...tree("dist/tetris"), ...tree("companion-site/dist")];
    const entries: ArchiveFile[] = [{ path: runnerName, bytes: runner, executable: true }, { path: "START-HERE.md", bytes: Buffer.from(guide) },
      ...paths.map(path => ({ path, bytes: read(path), executable: path === "poem" || path === "setup.sh" }))];
    const manifest = { version: 1, files: entries.map(file => ({ path: file.path, bytes: file.bytes.length, sha256: hash(file.bytes) })) };
    entries.push({ path: "MANIFEST.json", bytes: Buffer.from(JSON.stringify(manifest, null, 2) + "\n") });
    const archive = zipFiles(entries.sort((a, b) => a.path.localeCompare(b.path)).map(file => ({ ...file, path: `sonnets-for-tetris/${file.path}` })));
    writeFileSync(join(output, archiveName), archive);
    writeFileSync(join(output, "SHA256SUMS.txt"), `${hash(runner)}  ${runnerName}\n${hash(archive)}  ${archiveName}\n`);
    console.log(JSON.stringify({ runner: join(output, runnerName), zip: join(output, archiveName), files: entries.length, zipBytes: archive.length, sha256: hash(archive) }, null, 2));
  } else console.log(JSON.stringify({ runner: join(output, runnerName), bytes: runner.length, sha256: hash(runner), source: relative(root, dirname(fileURLToPath(import.meta.url))) }, null, 2));
} catch (error: unknown) { console.error(error); process.exitCode = 1; }
