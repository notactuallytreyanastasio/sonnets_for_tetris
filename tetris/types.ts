export const WIDTH = 10;
export const HEIGHT = 20;
export const FULL_ROW = (1 << WIDTH) - 1;

// Only board construction/decoding can establish this invariant: exactly 20
// integer masks in [0, 1023]. Bit 0 is the leftmost cell. No hidden rows.
declare const boardBrand: unique symbol;
export type Board = readonly number[] & { readonly [boardBrand]: true };

export const KINDS = ["I", "O", "T", "S", "Z", "J", "L"] as const;
export type PieceKind = (typeof KINDS)[number];
export type Rotation = 0 | 1 | 2 | 3;
export interface Point { readonly x: number; readonly y: number }
export interface Piece extends Point {
  readonly kind: PieceKind;
  readonly rotation: Rotation;
}

export interface PieceSource {
  readonly rng: number;
  readonly queue: readonly PieceKind[];
}

interface CommonState {
  readonly version: 1;
  readonly board: Board;
  readonly source: PieceSource;
  readonly score: number;
  readonly lines: number;
  readonly piecesLocked: number;
}

export type GameState = CommonState & (
  | { readonly phase: "playing"; readonly active: Piece }
  | { readonly phase: "paused"; readonly active: Piece }
  | { readonly phase: "game-over"; readonly active: null; readonly reason: "blocked-spawn" }
);

export type PlayingState = Extract<GameState, { readonly phase: "playing" }>;
export type GameOverState = Extract<GameState, { readonly phase: "game-over" }>;

export const ACTIONS = [
  "left", "right", "rotate-cw", "rotate-ccw", "soft-drop", "hard-drop", "tick", "toggle-pause",
] as const;
export type Action = (typeof ACTIONS)[number];

export function isAction(value: string): value is Action {
  return ACTIONS.some(action => action === value);
}

export function unreachable(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`);
}
