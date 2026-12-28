# Column heights and a useful Tetris evaluator

These are separately reproducible weight artifacts, compiled by TypeScript.
There is no retraining, gradient optimization, or gameplay-driven coefficient
search. The original Daughter files and the occupancy-v1 artifact are preserved.

```sh
npm run heights:verify
npm run evaluator:verify
npm test
npm run performance:verify
```

The first two commands rebuild only their respective experiment directories.
The last command runs the fixed held-out suite and writes
`tetris/benchmarks/geometry-held-out-v1.json`, including all action traces and
an explicit pass/fail assessment. It can take several minutes. Timing includes
candidate encoding, model inference and selection, but excludes model loading
and placement enumeration, which is reported separately.
Process CPU time is also recorded as a diagnostic; the acceptance threshold
still uses wall-clock selection time. On macOS, an optional transient idle-sleep
assertion keeps long measurements awake without changing persistent settings:

```sh
npm run build --silent
caffeinate -i node dist/tetris/performance-cli.js
```

## The height circuit

The input stays `half-row-v1`: start, 40 board tokens, clear count, terminal
status, and query. Row 0 is the top; bit 0 is the leftmost column. A height is
zero for an empty column, otherwise 20 minus its first occupied row. Holes below
that row count toward height.

Each used token has ballast `B = 2^20` in dimension 60. Half-row token embeddings
encode their five bits in dimensions 0–9. The ballast makes the RMS denominator
approximately `B/sqrt(128)`, allowing constant weight multipliers to cancel it
with small numerical error.

Layer 0, head 0 uses zero Q/K and position scores, so it takes a causal mean.
The value and output matrices write `44 * prefix_count / (position + 1)` into
dimensions 10–19. At a row-end token (positions 2, 4, …, 40), the smallest
nonzero prefix exceeds one: `44/41 > 1`. The feed-forward ReLU circuit writes
`ReLU(s) - ReLU(s - 1)` into dimensions 20–29. Thus each row contributes a flag
if its column has been occupied at or above that row.

Layer 1, head 1 selects just those twenty row ends using its position table:
zero at selected positions and -1000 elsewhere. It sums their flags into
dimensions 30–39. Position tables are shared between layers by head index;
using different heads keeps the two attention patterns separate.

The ten raw outputs are independent log-probability margins:

```text
height[j] = logP(vocabulary[76 + 2*j]) - logP(vocabulary[77 + 2*j])
```

These reserved tokens never appear in the input, so the pointer head adds no
copy probability to them. The shared softmax normalizer cancels in each margin.
Output embeddings have opposite height-coordinate coefficients
`±B/(2*sqrt(128))`. No rounding, clipping, inverse normalization, or external
height computation is used at inference. Returned values are approximate due
to RMS normalization and float32 storage/readout.

The height artifact changes 388,884/638,976 values (60.86%). It is a substantial
installation of an explicit circuit, not evidence of poetry knowledge transfer.
It retains the original network architecture and executes the pinned original
JavaScript inference code.

## From features to decisions

The evaluator is another artifact built on a copy of the height construction.
It retains all ten height readouts. The final query's layer-0 prefix coordinates
also sum to total occupancy. Two additional coordinates collect clear-count
and terminal metadata. Layer 1's feed-forward circuit sums
`ReLU(a-b) + ReLU(b-a)` for adjacent heights to calculate bumpiness.

The scalar readout uses vocabulary indices 74 and 75, with a new declared
meaning, `scaled-geometry-margin-v1`:

```text
(8 * cleared_lines + 4 * occupied_cells - 4.5 * aggregate_height
 - 0.3 * bumpiness - 4096 * terminal) / 64
```

Because `holes = aggregate_height - occupied_cells`, this is the existing
heuristic's formula on nonterminal candidates. The 4096 terminal penalty
dominates the range of geometric scores. Division by 64 keeps readout logits
within a numerically useful range without changing their ordering. All these
operations occur in network weights; the adapter supplies only encoded board
and metadata tokens and chooses the largest raw margin.

This artifact changes 389,142/638,976 original values (60.90%). Near-tied scores
can have different orderings because the network is approximate. The direct
JavaScript heuristic remains a comparison and is expected to be much faster.

## Reuse computation without changing it

Candidates often share many empty rows. A per-decision token trie uses the
original model's `Context.fork()` to reuse identical prefixes. It does not cache
answers across games, prune candidates, inspect features, or approximate model
scores. Tests compare every cached score exactly with independent full-prompt
inference, including duplicate inputs and original weights. Context branches
retain independent continuations and the same context-length bound.

## Validation

Each artifact is checked on 2,276 boards: the counter's 1,764 fixtures plus 256
random skylines with and without holes beneath their tops. The latter pairs
have identical heights but different occupancies. Every artifact yields 22,760
height measurements; the evaluator also yields 2,276 scalar measurements.
Independent reference routines are used only in verification, never policy
inference. The tolerance, fixed before running the suite, is 0.001.

Controls compare original weights and remove prefix flags or row aggregation.
Both height ablations return zero on nonempty control boards. A separate
evaluator ablation removes the scalar readout. Full boards and impossible game
states are intentional circuit fixtures; this is not exhaustive verification
over all 2^200 binary boards.

The reports retain every input, reference, raw output and error:

- [Height validation](experiments/column-heights-v1/validation.json)
- [Evaluator validation](experiments/geometry-evaluator-v1/validation.json)
- [Height tensor changes](experiments/column-heights-v1/manifest.json)
- [Evaluator tensor changes](experiments/geometry-evaluator-v1/manifest.json)

## Predeclared gameplay target

The user approved these targets before gameplay measurement:

- 20 paired held-out seeds, 1000–1019; 200-piece caps; policy seed 0.
- Mean survival at least 100 pieces and mean cleared lines at least 20.
- Both means strictly above random selection on the same seeds.
- Mean model-policy selection time below 1,000 ms on this machine.

The edited-policy smoke test used seed 0; the original baseline used seeds 0–4.
Coefficients come from the existing heuristic, not
the held-out games. Each policy gets a fresh per-game instance and the same
deterministic seven-bag sequence. The benchmark replays offered placements,
and validation independently replays every saved action trace afterward.

A piece-cap result is censored: it means survival reached 200, not that the
game would end there. This simplified ruleset has no gravity between decisions,
hold, hidden rows, or SRS. These results do not establish real-time play,
generalization beyond this game protocol, optimal strategy, or preservation
of poetry generation in the edited artifacts.

## Observed gameplay and the timing interruption

The complete first held-out run produced:

| Policy | Mean pieces | Mean lines | Capped games |
| --- | ---: | ---: | ---: |
| Random | 21.05 | 0 | 0/20 |
| Direct heuristic | 200 | 76.85 | 20/20 |
| Edited Daughter | 199 | 75.85 | 19/20 |

The edited model topped out on seed 1003 at 180 pieces and 59 lines. It beat
random on pieces and lines on every seed. All 8,401 turns across the three
policies independently replayed to their recorded final states.

The first run failed the latency target: 2,035.612 ms per selection. Two games
reported about 18–19 seconds per decision while process elapsed time exceeded
two hours with only about four minutes of accumulated CPU time. This suggests
machine suspension or scheduling interruption. The unfiltered report is kept
as [the interrupted run](benchmarks/geometry-held-out-interrupted-v1.json).

The full fixed repeat passed every target: **172.311 ms mean wall-clock
selection time**, with 175.837 ms mean process CPU time, on an Apple M5 running
Node v22.14.0. It used identical weights and coefficients with a temporary
macOS idle-sleep assertion. No samples were removed. All action traces and
final states exactly match the interrupted run, and all 8,401 turns replay
again. See [the accepted report](benchmarks/geometry-held-out-v1.json).
The 199-piece and 75.85-line means above are identical in both runs.
