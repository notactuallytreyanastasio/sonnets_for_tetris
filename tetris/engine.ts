import { createBoard, occupied } from "./board.js";
import { cells, nextRotation, spawn } from "./pieces.js";
import { createSource, draw } from "./random.js";
import { FULL_ROW, HEIGHT, unreachable } from "./types.js";
import type { Action, Board, GameState, Piece, PlayingState } from "./types.js";

export function fits(board: Board, piece: Piece): boolean {
  if (!Number.isInteger(piece.x) || !Number.isInteger(piece.y)) return false;
  return cells(piece).every(({ x, y }) => !occupied(board, x, y));
}

export function createGame(seed = 0): PlayingState {
  const [kind, source] = draw(createSource(seed));
  return Object.freeze({ version: 1, phase: "playing", board: createBoard(),
    active: spawn(kind), source, score: 0, lines: 0, piecesLocked: 0 });
}

export function level(state: GameState): number {
  return Math.floor(state.lines / 10) + 1;
}

export function gravityMilliseconds(state: GameState): number {
  return Math.max(80, 800 - (level(state) - 1) * 60);
}

export function landingPiece(board: Board, piece: Piece): Piece {
  let landing = piece;
  while (fits(board, { ...landing, y: landing.y + 1 })) {
    landing = { ...landing, y: landing.y + 1 };
  }
  return Object.freeze(landing);
}

function lock(state: PlayingState, piece: Piece, dropScore: number): GameState {
  const rows = [...state.board];
  for (const { x, y } of cells(piece)) {
    const row = rows[y];
    if (row === undefined) throw new Error("Cannot lock a piece outside the board");
    rows[y] = row | (1 << x);
  }
  const remaining = rows.filter(row => row !== FULL_ROW);
  const cleared = HEIGHT - remaining.length;
  const lineScore = [0, 100, 300, 500, 800][cleared];
  if (lineScore === undefined) throw new Error("A piece cannot clear more than four lines");
  const board = createBoard([...Array<number>(cleared).fill(0), ...remaining]);
  const [kind, source] = draw(state.source);
  const active = spawn(kind);
  const common = { version: state.version, board, source,
    score: state.score + dropScore + lineScore * level(state),
    lines: state.lines + cleared, piecesLocked: state.piecesLocked + 1 };
  return fits(board, active)
    ? Object.freeze({ ...common, phase: "playing", active })
    : Object.freeze({ ...common, phase: "game-over", active: null, reason: "blocked-spawn" });
}

function move(state: PlayingState, dx: number): GameState {
  const active = Object.freeze({ ...state.active, x: state.active.x + dx });
  return fits(state.board, active) ? Object.freeze({ ...state, active }) : state;
}

function rotate(state: PlayingState, direction: "cw" | "ccw"): GameState {
  if (state.active.kind === "O") return state;
  const rotation = nextRotation(state.active.rotation, direction);
  // Deliberately simple rules, not SRS: try in place, then horizontal kicks.
  for (const dx of [0, -1, 1, -2, 2]) {
    const active = Object.freeze({ ...state.active, rotation, x: state.active.x + dx });
    if (fits(state.board, active)) return Object.freeze({ ...state, active });
  }
  return state;
}

/** One logical action. No timers, I/O, global RNG, or mutation of inputs. */
export function step(state: GameState, action: Action): GameState {
  if (state.phase === "game-over") return state;
  if (action === "toggle-pause") {
    return Object.freeze({ ...state, phase: state.phase === "paused" ? "playing" : "paused" });
  }
  if (state.phase === "paused") return state;
  switch (action) {
    case "left": return move(state, -1);
    case "right": return move(state, 1);
    case "rotate-cw": return rotate(state, "cw");
    case "rotate-ccw": return rotate(state, "ccw");
    case "tick":
    case "soft-drop": {
      const active = Object.freeze({ ...state.active, y: state.active.y + 1 });
      return fits(state.board, active)
        ? Object.freeze({ ...state, active, score: state.score + (action === "soft-drop" ? 1 : 0) })
        : lock(state, state.active, 0);
    }
    case "hard-drop": {
      const landing = landingPiece(state.board, state.active);
      return lock(state, landing, 2 * (landing.y - state.active.y));
    }
    default: return unreachable(action);
  }
}
