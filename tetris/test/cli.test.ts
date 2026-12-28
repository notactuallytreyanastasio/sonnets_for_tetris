import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createGame, decodeState, step } from "../index.js";

const cli = fileURLToPath(new URL("../cli.js", import.meta.url));

test("headless CLI emits only JSON and reproduces engine actions", () => {
  const result = spawnSync(process.execPath, [cli, "--seed", "42", "--json", "--moves", "left,rotate-cw,hard-drop"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.deepEqual(decodeState(result.stdout), step(step(step(createGame(42), "left"), "rotate-cw"), "hard-drop"));
});

test("CLI help succeeds and malformed arguments fail cleanly", () => {
  const help = spawnSync(process.execPath, [cli, "--help"], { encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  for (const args of [["--seed", "-1"], ["--seed", "4294967296"], ["--seed", ""], ["--moves", "teleport"], ["--unknown"], []]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^tetris:/);
  }
});
