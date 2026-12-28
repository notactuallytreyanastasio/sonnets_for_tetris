# First weight edit: an occupied-cell counter

```sh
npm run counter:build    # deterministic separate weights + manifest
npm run counter:verify   # rebuild, run the full validation, save its report
```

All output goes to `tetris/experiments/occupancy-v1/`. The original files under
`daughter/` remain byte-for-byte unchanged. The artifact contains `weights.bin`,
a tensor-level `manifest.json`, and a `validation.json` report. No gradient
training, fitted coefficients, or score-driven search is used.

## What the model computes

The same `half-row-v1` encoding produces the same 44-token candidate prompt.
The original inference implementation, architecture, vocabulary, and metadata
are unchanged. The raw readout is still:

```text
log P(vocabulary[74]) - log P(vocabulary[75])
```

With the edited weights, this margin approximates the number of occupied cells
on the encoded board. It is not clamped, rescaled, or corrected after inference.
Rounding is used only as an additional validation metric. The reference count
lives in the verification module; it is not used to construct an inference input
or adjust the output. The compiler's five-bit lookup is written into weights
once, before any board is evaluated.

```ts
import { createBoard, createOccupancyCounter } from './tetris/index.js';

const counter = createOccupancyCounter(); // loads the generated artifact
const observed = counter.count({
  board: createBoard(Array<number>(20).fill(1023)),
  linesCleared: 0,
  terminal: false,
});
// Approximately 200, directly from the model's log-probability margin.
```

## The construction

1. **Store the local counts.** Each of the 64 half-row input tokens gets an
   embedding whose first two coordinates are `[c, sqrt(25 - c*c)]`, where `c`
   is the popcount of that token's five-bit pattern. Every such embedding has
   squared norm 25 in exact arithmetic. The framing tokens contribute zero
   count. The query token has a fixed ballast coordinate `B = 2^20`.
2. **Accumulate through attention.** In layer 0, head 0, zero Q and K and the
   final query's position-bias row. At that position attention is uniform over
   all 44 tokens. V reads the normalized count coordinate; O multiplies it by
   `44 * sqrt(25/128 + 1e-6)` and writes it into a separate sum coordinate.
3. **Keep that computation isolated.** Zero the other attention output
   projections and both feed-forward second matrices. Zero the input/output
   meaning matrices to remove descriptor contributions. The cached values for
   the active head depend only on the incoming token embedding. Retain unused
   tensors and entries from the original copy.
4. **Read the sum.** Only the two readout-token output embeddings and their
   position-43 biases are replaced. Their sum-coordinate weights are
   `+B/(2*sqrt(128))` and `-B/(2*sqrt(128))`. Neither readout token occurs in the
   input, so the pointer head adds no direct copy mass to them. The common
   probability normalizer cancels in their log-probability difference.

Immediately before the final RMS normalization, the query contains ballast `B`
and an accumulated count `C`. Ignoring float32 storage rounding, the margin is:

```text
C / sqrt(1 + C*C/(B*B) + 128*1e-6/(B*B))
```

The ballast makes the normalization error small over `0 <= C <= 200`, without
performing an inverse transform outside the network. Stored weights and returned
log probabilities are float32, so the result is a numerical approximation.
The acceptance threshold was fixed at **0.001 cells before validation**.

## Scope of the edit

This is a broad circuit installation, not a minimal edit to a poetry capability:
**189,954 of 638,976 float32 values change (about 29.73%)**. The manifest lists
the count for every tensor, including unchanged tensors. The original-weight
hash is preserved as provenance; the generated artifact hash is:

```text
3ab9e5bc2fac3f33669d63fdaaeed45c6104ccc891f903f49bfe0a73ac11463e
```

The supported input is the fixed 44-token protocol, with the query at position
43. This is not a variable-length text counter. Clear-count and terminal tokens
are deliberately ignored by this circuit. Occupancy is measured after the
candidate's line clears, because that is the board the existing codec encodes.

## Validation and controls

The full runner tests 1,764 inputs:

- Every count from 0 through 200 in top-filled and bottom-filled arrangements:
  402 cases.
- Every single occupied-cell position: 200 cases.
- Every possible row mask repeated across all rows: 1,024 cases.
- Seeded random boards: 128 cases, seed 20261224.
- Every line-clear/terminal metadata combination on a checkerboard: 10 cases.

The report records each board, exact reference count, raw output, and error.
These cases include mathematical boards that a game would immediately clear;
the circuit is being tested on arbitrary 10x20 binary boards. This is not an
exhaustive enumeration of all 2^200 boards.

Controls use counts 1, 25, 100, and 200. The original weights are measured with
the identical protocol. Three independent ablations remove the accumulator V
matrix, the count embedding coordinate, or the two readout columns. Each
ablated circuit should return zero rather than the correct nonzero count.

See [the full validation report](experiments/occupancy-v1/validation.json) and
[the exact tensor diff manifest](experiments/occupancy-v1/manifest.json).
Unit tests also cover determinism, unchanged original bytes, weight-index
bounds, checksum mismatch, nonfinite-weight rejection, and original-model parity.

## What this establishes

A successful run demonstrates an explicit counting computation implemented
through weights in the unchanged inference architecture. It does not establish
better Tetris play, preserved poetry ability, or knowledge transfer from poetry.
In particular, maximizing an occupancy count is not a useful Tetris objective
by itself. A useful evaluator will need additional computations and a separate
gameplay experiment.
