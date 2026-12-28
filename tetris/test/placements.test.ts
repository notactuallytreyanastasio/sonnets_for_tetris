import assert from "node:assert/strict";
import test from "node:test";
import {
  FULL_ROW, HEIGHT, KINDS, createBoard, createGame, enumeratePlacements, fits,
  replayPlacement, spawn, step,
} from "../index.js";
import { SEARCH_ACTIONS } from "../placements.js";
import type { GameState, Piece, PlayingState } from "../index.js";

function fixture(kind: Piece["kind"], rows: readonly number[] = Array<number>(HEIGHT).fill(0)): PlayingState {
  return { ...createGame(42), phase: "playing", active: spawn(kind), board: createBoard(rows) };
}

function boardKey(state: GameState): string {
  return `${state.board.join(",")}/${state.lines}`;
}

// Separate exhaustive oracle: never calls hard-drop or the placement search.
// Every terminal board must be reachable by ordinary downward locking too.
function lockBoards(initial: PlayingState): Set<string> {
  const queue = [initial];
  const visited = new Set<string>();
  const boards = new Set<string>();
  for (let head = 0; head < queue.length; head++) {
    const state = queue[head];
    assert.ok(state !== undefined);
    for (const action of SEARCH_ACTIONS) {
      const next = step(state, action);
      if (next.piecesLocked !== initial.piecesLocked) {
        assert.equal(next.piecesLocked, initial.piecesLocked + 1);
        boards.add(boardKey(next));
      } else if (next.phase === "playing") {
        const key = JSON.stringify(next.active);
        if (!visited.has(key)) { visited.add(key); queue.push(next); }
      }
    }
  }
  return boards;
}

test("empty-board counts deduplicate physically identical orientations", () => {
  const expected = { I: 17, O: 9, T: 34, S: 17, Z: 17, J: 34, L: 34 } as const;
  for (const kind of KINDS) {
    const state = fixture(kind);
    const placements = enumeratePlacements(state);
    assert.equal(placements.length, expected[kind], kind);
    assert.equal(new Set(placements.map(p => p.id)).size, placements.length);
    assert.deepEqual(placements[0].actions, ["hard-drop"]);
    for (const placement of placements) {
      assert.deepEqual(replayPlacement(state, placement), placement.result);
      assert.equal(placement.result.piecesLocked, 1);
      assert.ok(fits(state.board, placement.landing));
      assert.equal(fits(state.board, { ...placement.landing, y: placement.landing.y + 1 }), false);
      assert.ok(Object.isFrozen(placement));
      assert.ok(Object.isFrozen(placement.actions));
    }
    assert.ok(Object.isFrozen(placements));
  }
});

test("canonical paths are deterministic, shortest for simple moves, and leave input unchanged", () => {
  const state = fixture("O");
  const before = JSON.stringify(state);
  const placements = enumeratePlacements(state);
  const left = placements.find(p => p.landing.x === 2);
  assert.deepEqual(left?.actions, ["left", "hard-drop"]);
  assert.deepEqual(enumeratePlacements(state), placements);
  assert.equal(JSON.stringify(state), before);
  assert.throws(() => replayPlacement({ ...state, score: 100 }, placements[0]), /did not match/);
});

test("search finds a tuck beneath an overhang that straight drops cannot reach", () => {
  const rows = Array<number>(HEIGHT).fill(0);
  rows[16] = (1 << 4) | (1 << 5);
  const state = fixture("O", rows);
  const placements = enumeratePlacements(state);
  const tucked = placements.find(p => p.landing.x === 3 && p.landing.y === 18);
  assert.ok(tucked !== undefined, "the two-cell space under the roof is reachable from the side");
  assert.ok(tucked.actions.includes("soft-drop"));
  assert.equal(placements[0].landing.y, 14, "a straight drop stops above the overhang");
  const result = replayPlacement(state, tucked);
  assert.equal(result.board[19], 48);
  assert.deepEqual(new Set(placements.map(p => boardKey(p.result))), lockBoards(state));
});

test("search does not teleport through a barrier with a one-cell opening", () => {
  const rows = Array<number>(HEIGHT).fill(0);
  rows[16] = FULL_ROW ^ 1;
  const state = fixture("O", rows);
  const placements = enumeratePlacements(state);
  assert.ok(placements.every(p => p.landing.y <= 14));
  assert.deepEqual(new Set(placements.map(p => boardKey(p.result))), lockBoards(state));
});

test("search matches independent downward-lock exploration on a stepped stack", () => {
  const rows = Array<number>(HEIGHT).fill(0);
  rows[19] = 0b0011001111;
  rows[18] = 0b0001000011;
  rows[17] = 0b0000000001;
  for (const kind of ["I", "T", "S"] as const) {
    const state = fixture(kind, rows);
    const placements = enumeratePlacements(state);
    assert.deepEqual(new Set(placements.map(p => boardKey(p.result))), lockBoards(state));
    for (const placement of placements) replayPlacement(state, placement);
  }
});

test("line clears are reported after locking and before the next piece moves", () => {
  const rows = Array<number>(HEIGHT).fill(0);
  rows[19] = FULL_ROW & ~48;
  rows[18] = FULL_ROW & ~48;
  const state = fixture("O", rows);
  const clear = enumeratePlacements(state).find(p => p.linesCleared === 2);
  assert.ok(clear !== undefined);
  const result = replayPlacement(state, clear);
  assert.equal(result.lines, 2);
  assert.deepEqual(result.board, createBoard());
  assert.equal(result.active?.kind, state.source.queue[0]);
});

test("blocked next spawns are preserved as candidates rather than hidden from policies", () => {
  const rows = Array<number>(HEIGHT).fill(0);
  rows[0] = 120;
  rows[1] = 120;
  const state: PlayingState = { ...fixture("O", rows), active: { ...spawn("O"), y: 18 } };
  const placements = enumeratePlacements(state);
  assert.ok(placements.every(p => p.result.phase === "game-over"));
  for (const placement of placements) replayPlacement(state, placement);
});
