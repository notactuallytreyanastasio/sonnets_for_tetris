import type { Piece, PieceKind, Point, Rotation } from "./types.js";

type Cells = readonly [Point, Point, Point, Point];
type Rotations = readonly [Cells, Cells, Cells, Cells];

function points(a: number, b: number, c: number, d: number): Cells {
  const point = (index: number): Point => Object.freeze({ x: index % 4, y: Math.floor(index / 4) });
  return Object.freeze([point(a), point(b), point(c), point(d)]);
}

// Each orientation uses a 4x4 local grid; numbers are y*4+x. Explicit tables
// make orientation and spawn offsets inspectable without rotation arithmetic.
const SHAPES: Readonly<Record<PieceKind, Rotations>> = {
  I: [points(4, 5, 6, 7), points(2, 6, 10, 14), points(8, 9, 10, 11), points(1, 5, 9, 13)],
  O: [points(1, 2, 5, 6), points(1, 2, 5, 6), points(1, 2, 5, 6), points(1, 2, 5, 6)],
  T: [points(1, 4, 5, 6), points(1, 5, 6, 9), points(4, 5, 6, 9), points(1, 4, 5, 9)],
  S: [points(1, 2, 4, 5), points(1, 5, 6, 10), points(5, 6, 8, 9), points(0, 4, 5, 9)],
  Z: [points(0, 1, 5, 6), points(2, 5, 6, 9), points(4, 5, 9, 10), points(1, 4, 5, 8)],
  J: [points(0, 4, 5, 6), points(1, 2, 5, 9), points(4, 5, 6, 10), points(1, 5, 8, 9)],
  L: [points(2, 4, 5, 6), points(1, 5, 9, 10), points(4, 5, 6, 8), points(0, 1, 5, 9)],
};

export function cells(piece: Piece): readonly Point[] {
  return SHAPES[piece.kind][piece.rotation].map(p => ({ x: p.x + piece.x, y: p.y + piece.y }));
}

export function spawn(kind: PieceKind): Piece {
  return Object.freeze({ kind, rotation: 0, x: 3, y: 0 });
}

export function nextRotation(rotation: Rotation, direction: "cw" | "ccw"): Rotation {
  const clockwise = [1, 2, 3, 0] as const;
  const counterclockwise = [3, 0, 1, 2] as const;
  return (direction === "cw" ? clockwise : counterclockwise)[rotation];
}
