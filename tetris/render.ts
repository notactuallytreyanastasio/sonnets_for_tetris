import { encodeBoard } from "./board.js";
import { landingPiece, level } from "./engine.js";
import { cells } from "./pieces.js";
import type { GameState, Piece } from "./types.js";

/** Fixed 20x10 view. # settled, @ falling, + ghost, . empty. */
export function renderBoard(state: GameState, ghost = true): string {
  const rows = encodeBoard(state.board).split("\n").map(row => [...row]);
  function paint(piece: Piece, symbol: string): void {
    for (const { x, y } of cells(piece)) {
      const row = rows[y];
      if (row !== undefined && row[x] !== undefined) row[x] = symbol;
    }
  }
  if (state.active !== null) {
    if (ghost) paint(landingPiece(state.board, state.active), "+");
    paint(state.active, "@");
  }
  return rows.map(row => row.join("")).join("\n");
}

export function renderTerminal(state: GameState): string {
  const board = renderBoard(state).split("\n").map(row => `│${[...row].join(" ")}│`).join("\n");
  return [
    "TETRIS", `Score ${state.score}   Lines ${state.lines}   Level ${level(state)}`,
    `Next ${state.source.queue.slice(0, 5).join(" ")}   ${state.phase}`,
    "┌───────────────────┐", board, "└───────────────────┘",
    "←/a →/d move   ↑/x rotate   z reverse   ↓/s soft drop",
    "Space drop   p pause   r restart   q quit", "# settled   @ falling   + landing",
  ].join("\n");
}
