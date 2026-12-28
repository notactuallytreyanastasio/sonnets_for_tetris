import assert from "node:assert/strict";
import test from "node:test";
import {
  ACTIONS, FULL_ROW, HEIGHT, KINDS, cells, createBoard, createGame, decodeBoard,
  decodeState, encodeBoard, encodeState, fits, landingPiece, level, renderBoard, spawn, step,
} from "../index.js";
import type { Action, GameState, Piece, Rotation } from "../index.js";
import { createSource, draw } from "../random.js";

function fixture(active: Piece, rows: readonly number[] = Array<number>(HEIGHT).fill(0)): GameState {
  return { ...createGame(42), phase: "playing", active, board: createBoard(rows) };
}

function replay(state: GameState, actions: readonly Action[]): GameState {
  return actions.reduce(step, state);
}

test("board encoding is fixed-size, reversible, and left-to-right", () => {
  const rows = Array<number>(HEIGHT).fill(0);
  rows[0] = 1;
  rows[19] = 512;
  const board = createBoard(rows);
  const text = encodeBoard(board);
  assert.equal(text.split("\n")[0], "#.........");
  assert.equal(text.split("\n")[19], ".........#");
  assert.deepEqual(decodeBoard(text), board);
  rows[0] = FULL_ROW;
  assert.equal(board[0], 1);
  assert.ok(Object.isFrozen(board));
  for (const invalid of [[], Array<number>(20).fill(-1), Array<number>(20).fill(1024), Array<number>(20).fill(0.5)]) {
    assert.throws(() => createBoard(invalid));
  }
  assert.throws(() => decodeBoard(text + "\n"));
  assert.throws(() => decodeBoard(text.replace("#", "@")));
});

test("every shape and rotation has exactly four distinct cells", () => {
  const rotations: readonly Rotation[] = [0, 1, 2, 3];
  for (const kind of KINDS) for (const rotation of rotations) {
    const piece = { ...spawn(kind), rotation };
    assert.equal(cells(piece).length, 4);
    assert.equal(new Set(cells(piece).map(p => `${p.x},${p.y}`)).size, 4);
    assert.ok(fits(createBoard(), piece));
  }
});

test("seeded seven-bag source contains each kind once per bag", () => {
  let source = createSource(0);
  const sequence = [];
  for (let i = 0; i < 70; i++) {
    const [kind, next] = draw(source);
    sequence.push(kind);
    source = next;
  }
  for (let i = 0; i < 70; i += 7) assert.deepEqual(sequence.slice(i, i + 7).sort(), [...KINDS].sort());
  assert.deepEqual(createSource(0), createSource(0));
  assert.notDeepEqual(createSource(0), createSource(1));
  for (const seed of [-1, 0x100000000, NaN, 1.5]) assert.throws(() => createGame(seed));
});

test("movement stops at walls without mutating earlier states", () => {
  const initial = fixture(spawn("O"));
  const before = encodeState(initial);
  const left = replay(initial, Array<Action>(20).fill("left"));
  assert.equal(Math.min(...cells(left.active ?? spawn("O")).map(p => p.x)), 0);
  assert.strictEqual(step(left, "left"), left);
  const right = replay(initial, Array<Action>(20).fill("right"));
  assert.equal(Math.max(...cells(right.active ?? spawn("O")).map(p => p.x)), 9);
  assert.equal(encodeState(initial), before);
  assert.equal(fits(initial.board, { ...spawn("O"), x: 0.5 }), false);
});

test("four rotations restore an unobstructed piece and opposite rotations cancel", () => {
  for (const kind of KINDS) {
    const initial = fixture({ ...spawn(kind), y: 5 });
    assert.deepEqual(replay(initial, ["rotate-cw", "rotate-cw", "rotate-cw", "rotate-cw"]), initial);
    assert.deepEqual(replay(initial, ["rotate-cw", "rotate-ccw"]), initial);
  }
});

test("rotation uses horizontal kicks and fails when all positions collide", () => {
  const vertical: Piece = { kind: "I", rotation: 1, x: -2, y: 5 };
  const kicked = step(fixture(vertical), "rotate-cw");
  assert.equal(kicked.active?.rotation, 2);
  assert.equal(kicked.active?.x, 0);
  const rows = Array<number>(HEIGHT).fill(0);
  rows[5] = FULL_ROW & ~(1 << 4);
  rows[6] = FULL_ROW & ~(1 << 4);
  rows[7] = FULL_ROW & ~(1 << 4);
  rows[8] = FULL_ROW & ~(1 << 4);
  const trapped = fixture({ kind: "I", rotation: 1, x: 2, y: 5 }, rows);
  assert.ok(fits(trapped.board, vertical) === false);
  assert.strictEqual(step(trapped, "rotate-cw"), trapped);
});

test("hard drop locks, awards distance points, and spawns exactly one piece", () => {
  const initial = fixture(spawn("O"));
  const landing = landingPiece(initial.board, spawn("O"));
  assert.equal(landing.y, 18);
  const result = step(initial, "hard-drop");
  assert.equal(result.piecesLocked, 1);
  assert.equal(result.score, 36);
  assert.equal(result.board[18], 48);
  assert.equal(result.board[19], 48);
  assert.equal(result.active?.kind, initial.source.queue[0]);
  assert.equal(initial.board[19], 0);
});

test("tick gives no drop points; blocked downward movement locks immediately", () => {
  const initial = fixture({ ...spawn("O"), y: 17 });
  assert.equal(step(initial, "tick").score, 0);
  const down = step(initial, "soft-drop");
  assert.equal(down.score, 1);
  assert.equal(down.piecesLocked, 0);
  const locked = step(down, "soft-drop");
  assert.equal(locked.score, 1);
  assert.equal(locked.piecesLocked, 1);
});

test("one to four rows clear together; rows above shift down; scoring uses prior level", () => {
  const scores = [0, 100, 300, 500, 800];
  for (let count = 1; count <= 4; count++) {
    const rows = Array<number>(HEIGHT).fill(0);
    rows[10] = 1;
    for (let y = HEIGHT - count; y < HEIGHT; y++) rows[y] = FULL_ROW & ~(1 << 4);
    const state: GameState = { ...fixture({ kind: "I", rotation: 1, x: 2, y: 16 }, rows), lines: 9 };
    const result = step(state, "hard-drop");
    assert.equal(result.lines, 9 + count);
    assert.equal(result.score, scores[count]);
    assert.equal(result.board[10 + count], 1);
    assert.equal(result.board.length, HEIGHT);
    assert.equal(level(result), 2);
    assert.ok(result.board.every(row => row !== FULL_ROW));
  }
});

test("blocked spawn ends the game and terminal states ignore every action", () => {
  const rows = Array<number>(HEIGHT).fill(0);
  rows[0] = 0b0001111000;
  rows[1] = 0b0001111000;
  const over = step(fixture({ ...spawn("O"), y: 18 }, rows), "hard-drop");
  assert.equal(over.phase, "game-over");
  assert.equal(over.active, null);
  assert.equal(over.piecesLocked, 1);
  for (const action of ACTIONS) assert.strictEqual(step(over, action), over);
  assert.deepEqual(decodeState(encodeState(over)), over);
});

test("pause freezes all gameplay and resume restores it", () => {
  const initial = createGame(3);
  const paused = step(initial, "toggle-pause");
  assert.equal(paused.phase, "paused");
  for (const action of ACTIONS.filter(action => action !== "toggle-pause")) assert.strictEqual(step(paused, action), paused);
  assert.deepEqual(step(paused, "toggle-pause"), initial);
  assert.deepEqual(decodeState(encodeState(paused)), paused);
});

test("JSON checkpoint round-trips with identical future pieces and gameplay", () => {
  const first: readonly Action[] = ["left", "rotate-cw", "hard-drop", "right", "soft-drop"];
  const rest: readonly Action[] = ["hard-drop", "rotate-ccw", "hard-drop", "tick"];
  const state = replay(createGame(4294967295), first);
  const restored = decodeState(encodeState(state));
  assert.deepEqual(restored, state);
  assert.deepEqual(replay(restored, rest), replay(state, rest));
  assert.ok(Object.isFrozen(restored));
  assert.ok(Object.isFrozen(restored.source.queue));
  assert.ok(Object.isFrozen(restored.active));
});

test("snapshot decoder rejects malformed or colliding state", () => {
  const state = createGame(0);
  const bad: readonly unknown[] = [null, [], { ...state, version: 2 },
    { ...state, phase: "unknown" }, { ...state, active: null },
    { ...state, source: { rng: 0, queue: ["I", "I"] } },
    { ...state, source: { rng: -1, queue: ["I"] } },
    { ...state, score: -1 }, { ...state, board: [0] },
    { ...state, board: Array<number>(20).fill(FULL_ROW) },
    { ...state, active: { ...spawn("T"), rotation: 8 } },
    { ...state, active: { ...spawn("T"), x: 0.5 } },
    { ...state, phase: "game-over", active: null, reason: "oops" }];
  for (const input of bad) assert.throws(() => decodeState(JSON.stringify(input)));
});

test("ASCII observation keeps fixed dimensions and active/ghost cells out of the settled board", () => {
  const state = fixture(spawn("O"));
  const text = renderBoard(state);
  assert.equal(text.split("\n").length, 20);
  assert.ok(text.split("\n").every(row => row.length === 10));
  assert.equal([...text].filter(c => c === "@").length, 4);
  assert.equal([...text].filter(c => c === "+").length, 4);
  assert.equal(encodeBoard(state.board).includes("#"), false);
  assert.equal(renderBoard(state, false).includes("+"), false);
});

test("many seeded action sequences preserve board and active-piece invariants", () => {
  for (let seed = 0; seed < 30; seed++) {
    let state: GameState = createGame(seed);
    for (let i = 0; i < 120; i++) {
      const action = ACTIONS[(seed * 17 + i * 13) % 7];
      assert.ok(action !== undefined);
      const previous = encodeState(state);
      const next = step(state, action);
      assert.equal(encodeState(state), previous);
      assert.equal(next.board.length, 20);
      assert.ok(next.board.every(row => Number.isInteger(row) && row >= 0 && row < FULL_ROW));
      if (next.active !== null) assert.ok(fits(next.board, next.active));
      assert.ok(next.score >= state.score);
      assert.ok(next.lines >= state.lines);
      assert.deepEqual(decodeState(encodeState(next)), next);
      state = next;
    }
  }
});
