import assert from "node:assert/strict";
import test from "node:test";
import { inflateRawSync } from "node:zlib";
import { parseLiveArgs } from "../live-options.js";
import { crc32, zipFiles } from "../zip.js";

test("live CLI selects terminal/JSON behavior and validates portable options", () => {
  assert.deepEqual(parseLiveArgs([], true), { kind: "run", seed: 42, pieceLimit: 50, delayMs: 750, format: "screen", animate: true });
  assert.deepEqual(parseLiveArgs(["--json", "--seed", "0", "--pieces", "3"], true), { kind: "run", seed: 0, pieceLimit: 3, delayMs: 0, format: "json", animate: false });
  assert.deepEqual(parseLiveArgs(["--help"], false), { kind: "help" });
  for (const args of [["--seed"], ["--pieces", "0"], ["--seed", "4294967296"], ["--delay", "-1"], ["--plain", "--json"], ["--surprise"]]) assert.throws(() => parseLiveArgs(args, false));
});
test("ZIP entries carry interoperable CRC, lengths, UTF-8 flag and payload", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  const bytes = Buffer.from("風\nboard\n");
  const archive = zipFiles([{ path: "demo/poetry.txt", bytes }]);
  assert.equal(archive.readUInt32LE(0), 0x04034b50);
  assert.equal(archive.readUInt16LE(6), 0x800);
  const start = 30 + archive.readUInt16LE(26);
  assert.deepEqual(inflateRawSync(archive.subarray(start, start + archive.readUInt32LE(18))), bytes);
  const end = archive.length - 22;
  assert.equal(archive.readUInt32LE(end), 0x06054b50);
  assert.equal(archive.readUInt32LE(archive.readUInt32LE(end + 16)), 0x02014b50);
  assert.throws(() => zipFiles([{ path: "../outside", bytes }]));
  assert.throws(() => zipFiles([{ path: "a", bytes }, { path: "a", bytes }]));
});
