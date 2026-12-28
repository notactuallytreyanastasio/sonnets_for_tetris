import { createBoard } from "./board.js";
import { HEIGHT } from "./types.js";
import type { Board } from "./types.js";

export type ClearedLines = 0 | 1 | 2 | 3 | 4;
export interface CandidateObservation {
  readonly board: Board;
  readonly linesCleared: ClearedLines;
  readonly terminal: boolean;
}
export const TOKEN_PROTOCOL = Object.freeze({
  version: "half-row-v1", boardLength: 40, candidateLength: 44,
  start: 0, leftStart: 2, rightStart: 34, clearStart: 66,
  alive: 71, terminal: 72, query: 73, positive: 74, negative: 75,
});

export function clearedLines(value: number): ClearedLines {
  if (value !== 0 && value !== 1 && value !== 2 && value !== 3 && value !== 4) throw new Error("Clear count must be 0 to 4");
  return value;
}

export interface BoardTokenCodec {
  readonly vocabulary: readonly string[];
  encodeBoard(board: Board): string;
  decodeBoard(text: string): Board;
  encodeCandidate(observation: CandidateObservation): string;
  decodeCandidate(text: string): CandidateObservation;
}

export function createBoardTokenCodec(vocabulary: readonly string[]): BoardTokenCodec {
  if (vocabulary.length <= TOKEN_PROTOCOL.negative || new Set(vocabulary).size !== vocabulary.length
    || vocabulary.some(token => Array.from(token).length !== 1)) throw new Error("Codec needs distinct single-character vocabulary tokens through index 75");
  const vocab = Object.freeze([...vocabulary]);
  const ids = new Map(vocab.map((token, index) => [token, index]));
  function token(index: number): string {
    const value = vocab[index];
    if (value === undefined) throw new Error("Token index outside vocabulary");
    return value;
  }
  function half(symbol: string | undefined, start: number): number {
    const index = symbol === undefined ? undefined : ids.get(symbol);
    if (index === undefined || index < start || index >= start + 32) throw new Error("Invalid or misplaced half-row token");
    return index - start;
  }
  function encodeBoard(board: Board): string {
    return board.map(row => token(TOKEN_PROTOCOL.leftStart + (row & 31))
      + token(TOKEN_PROTOCOL.rightStart + (row >>> 5))).join("");
  }
  function decodeBoard(text: string): Board {
    const symbols = Array.from(text);
    if (symbols.length !== TOKEN_PROTOCOL.boardLength) throw new Error("Board encoding must contain exactly 40 tokens");
    return createBoard(Array.from({ length: HEIGHT }, (_, y) =>
      half(symbols[2 * y], TOKEN_PROTOCOL.leftStart) | (half(symbols[2 * y + 1], TOKEN_PROTOCOL.rightStart) << 5)));
  }
  function encodeCandidate(observation: CandidateObservation): string {
    return token(TOKEN_PROTOCOL.start) + encodeBoard(observation.board)
      + token(TOKEN_PROTOCOL.clearStart + clearedLines(observation.linesCleared))
      + token(observation.terminal ? TOKEN_PROTOCOL.terminal : TOKEN_PROTOCOL.alive) + token(TOKEN_PROTOCOL.query);
  }
  function decodeCandidate(text: string): CandidateObservation {
    const symbols = Array.from(text);
    if (symbols.length !== TOKEN_PROTOCOL.candidateLength || symbols[0] !== token(TOKEN_PROTOCOL.start)
      || symbols[43] !== token(TOKEN_PROTOCOL.query)) throw new Error("Invalid candidate framing");
    const clearToken = symbols[41];
    const clearId = clearToken === undefined ? undefined : ids.get(clearToken);
    if (clearId === undefined) throw new Error("Unknown clear-count token");
    const linesCleared = clearedLines(clearId - TOKEN_PROTOCOL.clearStart);
    const status = symbols[42];
    if (status !== token(TOKEN_PROTOCOL.alive) && status !== token(TOKEN_PROTOCOL.terminal)) throw new Error("Invalid terminal-status token");
    return Object.freeze({ board: decodeBoard(symbols.slice(1, 41).join("")), linesCleared,
      terminal: status === token(TOKEN_PROTOCOL.terminal) });
  }
  return Object.freeze({ vocabulary: vocab, encodeBoard, decodeBoard, encodeCandidate, decodeCandidate });
}
