import assert from "node:assert/strict";
import test from "node:test";
import { bilingualFrame } from "../bilingual.js";
import { createGame } from "../engine.js";
import { parseLiveArgs } from "../live-options.js";
import { startTranslator } from "../translator.js";

test("bilingual frames align verse lines across the board after wrapping", () => {
  const decision = { verse: { text: "風吹\n\n月" }, skyline: "空", placementId: "1", firstTiedId: "2" };
  for (const columns of [65, 80, 120]) {
    const frame = bilingualFrame(createGame(42), 42, decision,
      ["The wind blows through the trees beside the river", "", "Moon"], columns);
    const rows = frame.split("\n");
    assert.equal(rows.length, 24);
    assert.match(frame, /風吹 +│.+│ +The wind/);
    assert.match(frame, /月 +│.+│ +Moon/);
    assert.equal(rows.filter(row => row.includes("│")).length, 20);
    for (const row of rows) assert.ok(row.replace(/\p{Script=Han}/gu, "xx").length <= columns);
  }
});

test("translation can be disabled", () => {
  const args = parseLiveArgs(["--no-translation"], true);
  assert.ok(args.kind === "run" && args.noTranslation);
});

test("installed worker preserves verse boundaries across turns", async t => {
  const translator = startTranslator(new AbortController().signal);
  if (!translator) return t.skip("Optional translation environment absent");
  try {
    const lines = await translator.translate("我愛你。\n\n。");
    assert.match(lines[0]!, /love/i);
    assert.deepEqual(lines.slice(1), ["", "."]);
    assert.match((await translator.translate("我的名字"))[0]!, /name/i);
  } finally { translator.close(); }
});
