import { fits, landingPiece, step } from "./engine.js";
import { cells } from "./pieces.js";
import { WIDTH } from "./types.js";
import type { Action, GameOverState, GameState, Piece, PlayingState } from "./types.js";

export const SEARCH_ACTIONS = ["left", "right", "rotate-cw", "rotate-ccw", "soft-drop"] as const satisfies readonly Action[];
export type MovementAction = (typeof SEARCH_ACTIONS)[number];
export type PlacementPath = readonly [...MovementAction[], "hard-drop"];
export type PlacementResult = PlayingState | GameOverState;

export interface Placement {
  /** Physical occupied cells before line clearing; stable within this board. */
  readonly id: string;
  readonly landing: Piece;
  readonly actions: PlacementPath;
  readonly result: PlacementResult;
  readonly linesCleared: number;
}

/** A valid playing state always has at least its immediate hard drop. */
export type Placements = readonly [Placement, ...Placement[]];

interface SearchNode {
  readonly state: PlayingState;
  readonly path: readonly MovementAction[];
}

function positionKey(piece: Piece): string {
  return `${piece.x},${piece.y},${piece.rotation}`;
}

function landingKey(piece: Piece): string {
  return `${piece.kind}:${cells(piece).map(({ x, y }) => y * WIDTH + x).sort((a, b) => a - b).join(",")}`;
}

/**
 * BFS through the engine's real controls, including descents and tucks. Every
 * candidate ends in a hard drop. Symmetric orientations sharing occupied cells
 * are one placement; first discovery gives a shortest path, with stable ties.
 * There is no automatic gravity between actions in this search.
 */
export function enumeratePlacements(state: PlayingState): Placements {
  if (state.phase !== "playing" || !fits(state.board, state.active)) {
    throw new Error("Placement enumeration requires a valid playing state");
  }
  const queue: SearchNode[] = [{ state, path: [] }];
  const visited = new Set([positionKey(state.active)]);
  const candidates = new Map<string, Placement>();
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head];
    if (node === undefined) throw new Error("Missing search node");
    const landing = landingPiece(state.board, node.state.active);
    const id = landingKey(landing);
    if (!candidates.has(id)) {
      const result = step(node.state, "hard-drop");
      if (result.phase === "paused" || result.piecesLocked !== state.piecesLocked + 1) {
        throw new Error("Hard drop must lock exactly one piece without pausing");
      }
      const actions: PlacementPath = [...node.path, "hard-drop"];
      candidates.set(id, Object.freeze({ id, landing, actions: Object.freeze(actions), result,
        linesCleared: result.lines - state.lines }));
    }
    for (const action of SEARCH_ACTIONS) {
      const next = step(node.state, action);
      // A blocked downward action locks; never search into the next piece.
      if (next.phase !== "playing" || next.piecesLocked !== state.piecesLocked) continue;
      const key = positionKey(next.active);
      if (visited.has(key)) continue;
      visited.add(key);
      queue.push({ state: next, path: [...node.path, action] });
    }
  }
  const [first, ...rest] = candidates.values();
  if (first === undefined) throw new Error("A valid playing state must have a placement");
  const result: Placements = [first, ...rest];
  return Object.freeze(result);
}

/** Execute the promised controls and check the candidate belongs to this state. */
export function replayPlacement(state: PlayingState, placement: Placement): PlacementResult {
  const result = placement.actions.reduce<GameState>((current, action) => step(current, action), state);
  if (result.phase === "paused" || result.piecesLocked !== state.piecesLocked + 1 || JSON.stringify(result) !== JSON.stringify(placement.result)) {
    throw new Error("Placement replay did not match its advertised result");
  }
  return result;
}
