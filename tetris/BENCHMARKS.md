# Reachable placements and benchmarks

```sh
npm run benchmark
npm run benchmark -- --seeds 10,11,12 --pieces 500 --policies random,heuristic
```

The defaults are game seeds `0,1,2,3,4`, a 200-piece limit, policy RNG seed 0,
and both reference policies. For JSON without npm's log messages:

```sh
npm run build
node dist/tetris/benchmark-cli.js --seeds 42 --pieces 50 --json --trace > report.json
```

`--trace` includes the selected placement IDs, executable actions, and lines
cleared on every turn. It requires `--json`. A report includes configuration,
rules/search versions, policy descriptions, per-game metrics, final game states,
and per-policy summaries. No runtime dependencies were added.

## Placement contract

```ts
import { createGame, enumeratePlacements, replayPlacement } from './tetris/index.js';

const state = createGame(42); // PlayingState, not a possibly paused/over state
const candidates = enumeratePlacements(state); // readonly nonempty tuple
const choice = candidates[0];
const next = replayPlacement(state, choice); // PlayingState | GameOverState
```

`enumeratePlacements` accepts a `PlayingState` and returns frozen `Placement`
objects. Each contains:

| Field | Meaning |
| --- | --- |
| `id` | Piece kind and sorted cell indices of its landing, before clears |
| `landing` | The piece's final position and orientation before locking |
| `actions` | A readonly tuple of movement actions ending in `hard-drop` |
| `result` | The exact resulting state, including the next spawn or top-out |
| `linesCleared` | Lines cleared by this placement |

IDs distinguish physical occupied cells, not orientation labels. For example,
equivalent horizontal I orientations are one placement. IDs are scoped to a
board, not globally unique state identifiers. A placement/result belongs to
its originating state; `replayPlacement` executes its path and checks that the
result matches, instead of blindly accepting a precomputed board.

The search uses breadth-first traversal of the real engine's left, right,
clockwise rotation, counterclockwise rotation, and soft-drop actions, in that
order. Each visited position offers its hard-drop landing. It keeps the first
path to each distinct landing, yielding a shortest control sequence with stable
tie-breaking. Search stops at the first lock; it never explores the next piece.
Blocked next spawns remain candidates so policies can explicitly reject them.

Descending and then moving/rotating is allowed, so reachable tucks beneath
overhangs are included. Cavities that cannot be entered are excluded. There is
no automatic clock between controls: these are reachable paths under the
headless engine's simplified rotation/locking rules, not guarantees about
execution speed in a falling-piece terminal game. Soft-drop and hard-drop
points come from the canonical path; paths aren't optimized to farm score.

Tests compare results with a separate exhaustive downward-lock search, check
known empty-board counts, and replay every candidate in several fixtures.

## Policies and fairness

`PolicyFactory.create(seed)` makes a fresh `PlacementPolicy` per game. A policy
receives the current `PlayingState` and nonempty `Placements`; `choose` returns
an offered placement ID, synchronously or as a `Promise<string>`. Unknown IDs
fail the run with policy/seed context. There is no silent fallback.

```ts
import { runBenchmark } from './tetris/index.js';
import type { PolicyFactory } from './tetris/index.js';

const straight: PolicyFactory = {
  name: 'straight',
  description: 'Always hard drop in place',
  create: () => ({ choose: (_state, placements) => placements[0].id }),
};

const report = await runBenchmark({
  seeds: [0, 1, 2], pieceLimit: 200, policySeed: 0, trace: true,
}, [straight]);
```

The two built-in policies are:

- **Random:** uniform seeded selection over unique physical placements.
- **Heuristic:** avoid immediate top-out; maximize
  `8 × linesCleared − 0.5 × aggregateHeight − 4 × holes − 0.3 × bumpiness`.
  These are hand-chosen, untuned coefficients. A hole is an empty cell below
  an occupied cell in the same column; bumpiness sums adjacent column-height
  differences. Ties keep the first enumerated candidate.

Feature computation lives in the heuristic policy, not the enumerator. A future
model policy can inspect the raw candidate boards without using those features.
The `daughter-original` policy now evaluates raw candidate boards with the
unchanged poetry model. See [the token protocol](TOKENS.md) for the fixed
encoding, readout, integrity checks, and measured baseline. Edited weights
remain a future experiment.

Each policy receives the same game seeds, so all see the same seven-bag piece
stream up to the point each survives. Its private RNG starts at
`(policySeed XOR gameSeed) >>> 0`; random policy decisions do not advance game
randomness. Policies run sequentially with fresh instances; changing policy
order does not change baseline gameplay. The public state includes the source
queue/RNG, so custom policies have access to it; the baselines do not exploit
that access for lookahead.

## Reading results

- A `top-out` result carries a `GameOverState`; a `piece-limit` result carries a
  `PlayingState`. The TypeScript result union ties those fields together.
- Hitting the cap means survival is censored: that game could have continued.
  A top-out on the final allowed piece still counts as a top-out.
- Per-game results include lines, score, pieces, action/candidate counts,
  timings, and a final state. Summaries include mean/median lines, mean pieces
  and score, top-outs, caps, and mean candidate counts.
- Enumeration and policy-selection latency are measured separately with a
  monotonic clock, averaged per placed piece across all games. Selection time
  includes awaiting async policies. Total elapsed time also includes replay
  validation and bookkeeping, but excludes factory initialization.
- Gameplay/trace data is reproducible for the built-in policies; timing fields
  vary with machine load, runtime warm-up, and hardware. Custom policies must
  honor their seed for their own reproducibility.
- The harness validates unique uint32 seeds, a positive integer piece cap, and
  distinct nonempty policy names. A failed policy aborts the benchmark.

## First smoke baseline

[baseline-smoke.json](benchmarks/baseline-smoke.json) records a local run on
2026-12-24 with Node 22.14.0, seeds 0–4, policy seed 0, and a 200-piece cap.

| Policy | Mean lines | Mean pieces | Top-outs | Capped games |
| --- | ---: | ---: | ---: | ---: |
| Random | 0.0 | 20.8 | 5 | 0 |
| Heuristic | 76.8 | 200.0 | 0 | 5 |

This is a development smoke suite, not evidence of general or model performance.
Reserve different seeds for evaluating later weight edits. The saved report
omits turn traces to keep it compact; rerun with `--trace` for executable paths.
