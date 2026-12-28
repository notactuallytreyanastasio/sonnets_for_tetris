import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

export function startTranslator(signal: AbortSignal) {
  // Portable modules are unpacked to a temporary directory. Look for the
  // optional environment beside the launcher, never in the caller's cwd.
  const entry = process.argv[1] ?? "";
  const directory = entry.endsWith(".mjs") ? dirname(entry) : fileURLToPath(new URL("../../", import.meta.url));
  const root = directory.endsWith("/releases") && existsSync(join(directory, "../setup-translator.sh"))
    ? dirname(directory) : directory;
  const python = join(root, ".translator/bin/python");
  const worker = join(root, "tetris/translate.py");
  if (!existsSync(python) || !existsSync(worker)) return undefined;
  const child = spawn(python, ["-I", "-X", "utf8", worker], {
    env: { ...process.env, CT2_VERBOSE: "-1" }, stdio: ["pipe", "pipe", "inherit"]
  });
  const replies = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const close = (): void => { child.kill(); };
  child.on("error", () => child.stdout.destroy());
  child.stdin.on("error", close);
  signal.addEventListener("abort", close, { once: true });
  return {
    close,
    async translate(text: string): Promise<string[]> {
      const lines = text.split("\n");
      const timer = setTimeout(close, 15000);
      try {
        child.stdin.write(JSON.stringify(lines) + "\n");
        const reply = await replies.next();
        if (reply.done) throw new Error("Translation worker stopped");
        const result: unknown = JSON.parse(reply.value);
        if (!Array.isArray(result) || result.length !== lines.length || !result.every(x => typeof x === "string"))
          throw new Error("Invalid translation");
        return result;
      } finally { clearTimeout(timer); }
    }
  };
}
