import { createBoard } from "./board.js";
import { fits } from "./engine.js";
import { KINDS } from "./types.js";
import type { GameState, Piece, PieceKind, PieceSource, Rotation } from "./types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error("Expected an object");
  return value;
}

function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function integer(value: unknown, name: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}`);
  }
  return value;
}

function isKind(value: unknown): value is PieceKind {
  return KINDS.some(kind => kind === value);
}

function kind(value: unknown): PieceKind {
  if (!isKind(value)) throw new Error("Unknown piece kind");
  return value;
}

function rotation(value: unknown): Rotation {
  if (value !== 0 && value !== 1 && value !== 2 && value !== 3) throw new Error("Rotation must be 0, 1, 2, or 3");
  return value;
}

function piece(value: unknown): Piece {
  const p = record(value);
  return Object.freeze({ kind: kind(p["kind"]), rotation: rotation(p["rotation"]),
    x: integer(p["x"], "x", -3, 9), y: integer(p["y"], "y", 0, 19) });
}

function source(value: unknown): PieceSource {
  const s = record(value);
  const raw = s["queue"];
  if (!isArray(raw) || raw.length < 1 || raw.length > 7) throw new Error("Queue must contain 1 to 7 pieces");
  const queue = raw.map(kind);
  if (new Set(queue).size !== queue.length) throw new Error("Remaining seven-bag pieces must be distinct");
  return Object.freeze({ rng: integer(s["rng"], "rng", 0, 0xffffffff), queue: Object.freeze(queue) });
}

export function encodeState(state: GameState): string {
  return JSON.stringify(state);
}

/** Treat JSON as unknown; establish invariants before it enters the engine. */
export function decodeState(text: string): GameState {
  const raw: unknown = JSON.parse(text);
  const s = record(raw);
  if (s["version"] !== 1) throw new Error("Unsupported state version");
  const rows = s["board"];
  if (!isArray(rows)) throw new Error("Board must be an array");
  const board = createBoard(rows.map(row => integer(row, "row", 0, 1023)));
  const common = { version: 1 as const, board, source: source(s["source"]),
    score: integer(s["score"], "score"), lines: integer(s["lines"], "lines"),
    piecesLocked: integer(s["piecesLocked"], "piecesLocked") };
  const phase = s["phase"];
  if (phase === "game-over") {
    if (s["active"] !== null || s["reason"] !== "blocked-spawn") throw new Error("Invalid game-over state");
    return Object.freeze({ ...common, phase, active: null, reason: "blocked-spawn" });
  }
  if (phase !== "playing" && phase !== "paused") throw new Error("Unknown game phase");
  const active = piece(s["active"]);
  if (!fits(board, active)) throw new Error("Active piece overlaps the board or its boundary");
  return Object.freeze({ ...common, phase, active });
}
