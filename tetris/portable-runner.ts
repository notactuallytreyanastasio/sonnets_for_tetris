import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

const payload = "__SONNETS_PAYLOAD__";
const expected = "__SONNETS_PAYLOAD_SHA256__";
function array(value: unknown): value is readonly unknown[] { return Array.isArray(value); }
function unpack(): string {
  const compressed = Buffer.from(payload, "base64");
  if (createHash("sha256").update(compressed).digest("hex") !== expected) throw new Error("Embedded payload checksum mismatch");
  const parsed: unknown = JSON.parse(gunzipSync(compressed, { maxOutputLength: 64 * 1024 * 1024 }).toString("utf8"));
  if (typeof parsed !== "object" || parsed === null || !("version" in parsed) || parsed.version !== 1
    || !("files" in parsed) || !array(parsed.files) || parsed.files.length > 256) throw new Error("Invalid embedded manifest");
  const root = mkdtempSync(join(tmpdir(), "sonnets-for-tetris-"));
  const names = new Set<string>();
  try {
    for (const file of parsed.files) {
      if (typeof file !== "object" || file === null || !("path" in file) || typeof file.path !== "string"
        || !("base64" in file) || typeof file.base64 !== "string" || !("sha256" in file) || typeof file.sha256 !== "string") throw new Error("Invalid embedded file");
      if (!file.path.split("/").every(part => part !== "." && part !== ".." && /^[A-Za-z0-9._-]+$/.test(part)) || names.has(file.path)) throw new Error("Invalid embedded path");
      names.add(file.path);
      const bytes = Buffer.from(file.base64, "base64");
      if (createHash("sha256").update(bytes).digest("hex") !== file.sha256) throw new Error(`Embedded checksum mismatch: ${file.path}`);
      const destination = join(root, file.path); mkdirSync(dirname(destination), { recursive: true }); writeFileSync(destination, bytes);
    }
    if (!names.has("dist/tetris/live-cli.js")) throw new Error("Missing embedded entry point");
    return root;
  } catch (error: unknown) { rmSync(root, { recursive: true, force: true }); throw error; }
}
try {
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 20) throw new Error("This runner requires Node.js 20 or newer");
  const root = unpack();
  const cleanup = (): void => rmSync(root, { recursive: true, force: true });
  process.once("exit", cleanup);
  try { await import(pathToFileURL(join(root, "dist/tetris/live-cli.js")).href); }
  finally { process.removeListener("exit", cleanup); cleanup(); }
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1;
}
