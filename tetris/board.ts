import { FULL_ROW, HEIGHT, WIDTH } from "./types.js";
import type { Board } from "./types.js";

function isBoard(value: readonly number[]): value is Board {
  return value.length === HEIGHT && value.every(row =>
    Number.isInteger(row) && row >= 0 && row <= FULL_ROW);
}

export function createBoard(rows: readonly number[] = Array<number>(HEIGHT).fill(0)): Board {
  // Copy so callers cannot mutate the board through their input array.
  const copy = [...rows];
  if (!isBoard(copy)) throw new Error(`Board must contain ${HEIGHT} integer masks from 0 to ${FULL_ROW}`);
  return Object.freeze(copy);
}

export function rowAt(board: Board, y: number): number {
  const row = board[y];
  if (row === undefined) throw new RangeError(`Row ${y} is outside the board`);
  return row;
}

export function occupied(board: Board, x: number, y: number): boolean {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return true;
  return (rowAt(board, y) & (1 << x)) !== 0;
}

export function encodeBoard(board: Board): string {
  return board.map(row => Array.from({ length: WIDTH }, (_, x) =>
    (row & (1 << x)) === 0 ? "." : "#").join("")).join("\n");
}

export function decodeBoard(text: string): Board {
  const rows = text.split("\n");
  if (rows.length !== HEIGHT || rows.some(row => !/^[.#]{10}$/.test(row))) {
    throw new Error("Board text must be exactly 20 rows of 10 dots/hashes, without a trailing newline");
  }
  return createBoard(rows.map(row => [...row].reduce((mask, cell, x) =>
    cell === "#" ? mask | (1 << x) : mask, 0)));
}
