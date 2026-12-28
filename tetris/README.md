# Terminal Tetris

From the project root:

```sh
npm install
npm run tetris -- --seed 42
```

Node.js 20 or newer. TypeScript and Node types are development dependencies;
the compiled game has no runtime dependencies.

Move with left/right arrows or A/D. Up, W, or X rotates clockwise; Z rotates
counterclockwise. Down/S soft-drops, Space hard-drops, P pauses, R restarts with
the same seed, and Q or Ctrl-C quits. Use a terminal at least 60 columns by 30
rows. The CLI restores the cursor and normal screen on exit.

For scripts, build once and call Node directly (this keeps npm's messages out
of JSON output):

```sh
npm run build
node dist/tetris/cli.js --seed 42 --json
node dist/tetris/cli.js --seed 42 --moves left,rotate-cw,hard-drop --json
```

Headless mode has no automatic clock. Include `tick` actions to advance gravity.
`--moves` without `--json` prints one final terminal view. Invalid arguments
report an error on stderr and exit with status 1.

## State contract

`GameState` is a readonly, versioned discriminated union:

- `playing`: an active falling piece; actions advance gameplay.
- `paused`: an active piece; only `toggle-pause` changes state.
- `game-over`: `active: null`, with reason `blocked-spawn`; all actions are inert.

The engine returns frozen states and nested data. `step(state, action)` is pure:
it does not read the clock, use global randomness, or modify its input. A no-op
can return the input object. JSON enters without unchecked type casts:
`decodeState` takes untrusted text, validates its fields and active-piece
collision constraints, and produces a frozen state.

| Field | Meaning |
| --- | --- |
| `version` | Snapshot schema version, currently `1` |
| `board` | Exactly 20 row masks, top to bottom; integers `0..1023` |
| `active` | `{ kind, rotation, x, y }`, or `null` when over |
| `source.rng` | Unsigned 32-bit random-generator state |
| `source.queue` | Unused pieces of the current seven-bag, in draw order |
| `score`, `lines`, `piecesLocked` | Cumulative counters |

Board bit 0 is the **leftmost** cell: `1` means `#.........`, `512` means
`.........#`, and `1023` means a full row. The board contains **settled cells
only**. `createBoard` validates dimensions and masks, copies its input, and
returns an opaque `Board` type. Derive level as `floor(lines / 10) + 1`.

Piece kinds are `I | O | T | S | Z | J | L`; rotation is `0 | 1 | 2 | 3`.
Coordinates locate the top-left of a piece's 4x4 local shape grid. `x` may be
negative if empty padding lies outside the board. Every occupied cell must be
inside the visible 10x20 board. There are no hidden spawn rows.

Actions are a closed string union:

```text
left right rotate-cw rotate-ccw soft-drop hard-drop tick toggle-pause
```

The original seed alone cannot restore an in-progress game. A complete JSON
snapshot includes the queue and generator state, so future pieces reproduce
exactly after decoding. The board alone is an observation, not a checkpoint.

```ts
import {
  createGame, step, encodeState, decodeState, encodeBoard, renderBoard,
} from './tetris/index.js';

const initial = createGame(42);
const moved = step(initial, 'left');
const dropped = step(moved, 'hard-drop');
const restored = decodeState(encodeState(dropped));

encodeBoard(restored.board); // 20 lines of 10 characters: . empty, # settled
renderBoard(restored);      // same dimensions; adds @ active and + ghost
```

These `.js` import specifiers are intentional in TypeScript with NodeNext.
JavaScript consumers import `dist/tetris/index.js` after building.

## Rules

- Each shuffled bag contains all seven tetrominoes once. A seed of zero is valid.
- Pieces spawn at local-grid origin `(3, 0)`, rotation 0. A collision on spawn
  ends the game after the previous piece locks and clears lines.
- Downward movement blocked by the floor or stack locks immediately. There is
  no lock delay. Hard drop moves to the lowest legal position and locks.
- Rotation tries offsets `0, -1, +1, -2, +2` horizontally, in that order. No
  vertical kicks; this is a simplified ruleset, **not Guideline SRS**. O does
  not change when rotated.
- Clear all full rows simultaneously and insert empty rows at the top.
- One/two/three/four lines score `100/300/500/800 × level` using the level
  before the clear. Soft drop scores 1 per moved cell; hard drop scores 2.
- Gravity begins at 800 ms, decreases by 60 ms per level, and bottoms at 80 ms.
  Sideways movement and rotation do not reset its timer. Pause, restart, and
  spawning a new piece do. Timing belongs to the CLI, not the game state.
- No hold, combos, or T-spin scoring. The benchmark can evaluate placements
  using the original Daughter model; interactive keyboard play is unchanged.

## Layout and checks

`types.ts` owns contracts; `board.ts` owns board construction and text encoding;
`pieces.ts` defines shapes; `random.ts` owns the seven-bag source; `engine.ts`
owns transitions; `snapshot.ts` validates JSON; `render.ts` renders views;
`cli.ts` owns terminal input, output, and timers.

`placements.ts` searches reachable landings; `policies.ts` contains policy
contracts and reference opponents; `benchmark.ts` runs paired experiments;
`benchmark-cli.ts` exposes those experiments at the command line. See
[placement search and benchmarks](BENCHMARKS.md) for their contracts and usage.

The [first weight-edit experiment](COUNTER.md) installs an occupied-cell counter
in a separate artifact. Run `npm run counter:verify` to reproduce its construction
and validation without modifying the original Daughter weights.

```sh
npm run typecheck
npm test
```

The compiler enables strict checking, unchecked-index checks, exact optional
properties, exhaustive switch handling, and unused-code checks. Tests cover
rules, deterministic replay, snapshot validation, immutable transitions,
headless CLI behavior, and the existing Daughter model.

The [poetry feedback experiment](POETRY.md) lets original Daughter's generated
verse break ties between equally scored geometry moves. Run
`npm run duet -- --seed 42 --pieces 20` to watch, or add `--json` for explicit
board, verse, RNG, and decision records. Both existing weight artifacts are
preserved; this uses two models with no additional training or weight edits.

## Portable live poetry game

Run `npm run live` to watch the board and generated poetry in your terminal.
Build shareable artifacts with `npm run package`: `releases/sonnets-for-tetris.mjs`
is a single self-contained script (Node 20+, no install or network required);
`releases/sonnets-for-tetris-portable.zip` includes it plus all four weight files,
source, tests, benchmark evidence, and the static research notebook.

```sh
node releases/sonnets-for-tetris.mjs --seed 42 --pieces 50
node releases/sonnets-for-tetris.mjs --help
```

The heuristic is programmed into the geometry weights. The unchanged original
model generates verses and ranks equally scored moves after them.
