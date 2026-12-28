# Poetry influences play

This experiment combines two preserved copies of Daughter: the programmed
geometry evaluator measures boards, and the original poetry model generates text.
There is no new weight edit, training, search for coefficients, or claim that one
weight file now performs both jobs. The Tetris strategy remains the heuristic we
programmed into the geometry weights.

## Run it

```sh
npm run duet -- --seed 42 --pieces 20
# One complete decision record per line, including explicit poetry memory:
node dist/tetris/duet-cli.js --seed 42 --pieces 20 --json
# Five fresh paired games per policy, 500-piece caps, independent replay/audits:
npm run duet:verify
```

Verification writes `benchmarks/poetry-feedback-v1.json` exclusively: it refuses
to overwrite an existing report. Archive an existing report explicitly before a
repeat. On macOS, prevent idle suspension during measurement with
`caffeinate -i node dist/tetris/duet-verify-cli.js` after building.

## The loop

1. Enumerate reachable placements using the existing engine.
2. Read each candidate's score and ten heights from the geometry network. Also
   read the current board's heights from that network.
3. Round the scalar to its declared rational lattice, spacing 1/640. Reject
   deviations greater than 0.0001. This resolves numerical near-ties and is a new,
   versioned adapter, also used by the fixed-tie baseline.
4. Map integer heights 0–20 to `空草花葉枝木春風雨秋霜雪冬山月星雲夜天光日`.
   This arbitrary, hand-assigned alphabet turns the skyline into ten characters.
   It is not a learned correspondence between Chinese meanings and geometry.
5. Prompt original Daughter with a boundary marker, the last 14 characters of the
   preceding verse, a newline, the current skyline, a newline, and `今夜的風`.
   Sample 28 characters at temperature 0.85 using a separate seeded RNG.
   Boundary and unknown tokens are excluded; punctuation and repetition remain.
6. Among placements tied for the largest geometry score, choose the candidate
   skyline with the greatest mean conditional log likelihood **after the verse**.
   Exact language-likelihood ties retain enumeration order. Duplicate skylines
   cannot be distinguished by this readout.
7. Execute the stored controls. Carry the verse and RNG state to the next turn.

Poetry only breaks ties in a one-step heuristic. Equal immediate scores do not
imply equal future value, so this can help or hurt survival. Generating a verse
every turn also costs time, including turns without a meaningful tie.

`PoetryMemory` explicitly stores the turn, RNG, and previous verse. The game RNG
is separate. Decisions preserve before/after boards and memory, the prompt and
raw generated text, all tied skyline likelihoods, and the selected placement ID.
The context is bounded: 31 prompt characters at most, 28 generated characters,
and ten candidate characters, well within the original 128-character window.
No network service is required.

## Measurement fixed before the run

Compare `daughter-lattice-v1` (first maximum after rounding) and
`daughter-poetry-v1` on seeds 2000–2004 with 500-piece caps and policy seed 0.
These seeds are separate from the earlier development and 20-seed acceptance
suite. Coefficients and the skyline alphabet are fixed before measurement.
Report wall and process CPU selection times. The original 200-piece results
remain in their own reports; different caps and adapters are not interchangeable.

After each poetry game, outside timed selection, independently compute the
reference score and heights for every evaluated candidate. Verify lattice
agreement and that every chosen move has the maximum primary score. Replay
all controls for both policies independently and compare complete final states.

On the first 32 observed turns with tied candidates having distinct skylines:

- Replace the board's ten conditioning characters with ten empty-board symbols,
  retaining memory, positions, and sampling RNG. Count changed verses/choices.
- Hold the board, prompt, and tied candidates fixed; generate alternate verses
  using RNG seeds offset by 1, 17, and 999. Rank the same candidates after each
  alternate verse and record any changed choice. Seed has no direct path to the
  ranker, so effects travel through the generated text.

These are conditional interventions on a selected set of tie states, not 32
independent games or an estimate of how often arbitrary poems change play.
Changing both the current conditioning and generated continuation in the
blackout control tests that combined path. The verse intervention holds the
conditioning fixed and isolates the continuation's effect.

Original text may be repetitive or fragmentary. The report preserves it as
produced; no polished English substitutes, claims of semantic understanding,
or claims of better poetry are attached to it.

## Validation failure retained

The first trial completed all five fixed-tie games (pieces 240, 500, 500, 500,
500; lines 79, 197, 198, 194, 196). The first poetry game's independent audit
then stopped on JavaScript's signed zero: strict equality distinguishes `-0`
from `0`, though numeric score ordering and tie selection do not. The console
log is retained as `benchmarks/poetry-feedback-signed-zero-failure-v1.log`.
No complete combined report was produced by that attempt.

The readout now canonicalizes zero and has regression checks for negative zero
and tiny negative score errors. This changes no score ordering, tie group,
weights, coefficients, or sampling settings. The full fixed trial is repeated.
The verifier now checkpoints every completed game, including all its raw poetry
decisions, to `benchmarks/poetry-feedback-games-v1.jsonl` **before** auditing it.
A checkpoint entry means a game finished, not that its audit passed. The final
report is written only after all audits, action replays and interventions finish.
Both report and checkpoint paths must be archived before an intentional repeat.

Timing is observational on a shared machine. Policies run sequentially, and
within-run timing can vary substantially; their mean difference is not an
isolated estimate of poetry overhead. During the repeat, a one-second OS process
sample confirmed active computation while a control game was slow. Its timing
remains included. No samples are discarded or substituted from the failed run.

The game comparison uses the first enumerated maximum as its control. It does
not include a random tie-breaker or a full-game skyline-blackout policy. A gain
over the fixed control would not establish an advantage over those alternatives.

## Completed result

All ten games passed: 4,526 turns independently replayed and 52,789 poetry
candidates audited. Both policies reached the 500-piece cap on four of five
seeds. Fixed ties averaged 448 pieces and 172.8 lines; poetry averaged 457.2
pieces and 176.4 lines. Poetry changed 229 of 390 tied decisions relative to
the first candidate on the same board. Alternate verses changed 3 of 96
choices across the 32 intervention boards. Skyline blackout changed all 32
verses and eight choices. This establishes a path from generated text to
action, not a general gameplay advantage or semantic understanding.

Mean selection times were 417.47 ms for fixed ties and 1,107.93 ms for poetry
(CPU: 363.09 and 692.22 ms). This opt-in two-model experiment does not meet
the earlier geometry-only latency target. The earlier accepted policy and
its measurements remain intact. All 62 tests pass, including portable CLI
argument and ZIP format checks.

## Portable live player

Run `npm run live` from source, or `node sonnets-for-tetris.mjs` from the
release. The single file embeds both runtime models and the game. Node 20+
is the only runtime dependency. `--plain` prints snapshots; `--json` emits
reproducible decision records; `--help` lists controls. `npm run package`
builds that runner and a ZIP containing all four weight files, source,
tests, evidence, and the static research notebook.
