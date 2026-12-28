# Board tokens and the original Daughter baseline

```sh
npm run benchmark -- --seeds 0,1,2,3,4 --pieces 200 --policies random,heuristic,daughter-original
```

The default benchmark still runs only the inexpensive random/heuristic policies.
Explicitly request `daughter-original` to load the model. Build once, then call
`node dist/tetris/benchmark-cli.js` with `--json --trace` for a clean machine-readable
report. The original weights, metadata, inference script, and poetry CLI are unchanged.

## Frozen protocol: half-row-v1

Each settled row is an integer mask `0..1023`; bit zero is the leftmost cell.
The left five cells are `row & 31`, and the right five are `row >>> 5`. Each
half has its own bank of 32 characters from the existing Daughter vocabulary.
Rows are encoded top to bottom, left half before right half.

| Role | Vocabulary indices |
| --- | --- |
| Start marker | 0 (`~`) |
| Unknown; never used | 1 |
| Left half, value 0..31 | 2..33 |
| Right half, value 0..31 | 34..65 |
| Lines cleared, 0..4 | 66..70 |
| Not terminal / terminal | 71 / 72 |
| Query | 73 |
| Positive / negative readout; output only | 74 (`晚`) / 75 (`這`) |

The board alone is exactly 40 characters. A candidate prompt is exactly 44:

```text
START + BOARD[40] + CLEARS + TERMINAL + QUERY
```

The input describes the candidate's settled board **after** line clearing,
its clear count, and whether the next spawn ends the game. It omits active
piece, future pieces, cumulative score, and externally computed heuristic
features. It is a candidate evaluation input, not a full game checkpoint.

The codec validates framing and alternating token banks. It decodes every row
losslessly; tests exhaust all 1,024 row patterns at all 20 positions. Some
vocabulary characters are whitespace, so display encoded strings with JSON
escaping and do not trim, normalize, or split them by whitespace.

```ts
import { createBoardTokenCodec, loadOriginalDaughter } from './tetris/index.js';
const model = loadOriginalDaughter();
const codec = createBoardTokenCodec(model.vocabulary);
const text = codec.encodeCandidate({ board, linesCleared: 0, terminal: false });
const observation = codec.decodeCandidate(text);
```

## Fixed scoring, no training

For every offered candidate, start a fresh model context, write its 44-token
prompt, and read the next-character log probabilities. Prefer the largest:

```text
log P(vocabulary[74]) - log P(vocabulary[75])
```

These are arbitrary output symbols, not Chinese words meaning good/bad gameplay.
Both symbols are absent from input, preventing direct pointer-copy mass onto
either readout. Selection is deterministic; ties keep the first enumerated
candidate. There is no sampling, temperature, heuristic reranking, or terminal
filter. Nonfinite readout probabilities cause an error rather than a fallback.
The external heuristic baseline does avoid terminal placements and uses board
features; that behavior is not supplied to Daughter.

The mapping and readout were recorded in Deciduous before gameplay measurement.
Changing either requires a new protocol/baseline, not relabeling this result.

## Original-model bridge

`daughter-model.ts` loads the exact original `model.js` in `node:vm`. This is a
loader, not a security sandbox. It pins the weights, inference code, and
metadata by SHA-256 before evaluating the script, and initializes from those
same verified bytes. Each boundary from the untyped VM is treated as `unknown`
and checked. Cross-realm float arrays are copied into native `Float32Array`s.
The bridge rejects unknown input characters and context overflow. A test
compares its full probability vector exactly with the original JS loader.

| Asset | SHA-256 |
| --- | --- |
| weights.bin | `c5eec640fe2d67322d0d941c1519bc04d019a273829678097e3fc5f20a696142` |
| model.js | `4227405d6e21f3aaa8f99003f6d5ad4eca8a7233937f2b0d31dd586c64cfa72f` |
| metadata.json | `fcde5b42bdcec843b03cc4c2433e658eec12b38cb90418185f98772c1ff6b4c7` |

The compiled loader resolves assets relative to `dist/tetris/`, independently
of the shell's working directory. Reports carry optional policy provenance:
asset hashes, codec/readout versions, token identities, tie-breaking, and Node
version. Model initialization is excluded from per-move timing.

## Measured starting point

[daughter-original-v1.json](benchmarks/daughter-original-v1.json) contains the
full paired run and executable traces: seeds 0–4, policy seed 0, cap 200,
Node 22.14.0, measured 2026-12-24.

| Policy | Mean lines | Mean pieces | Top-outs | Capped |
| --- | ---: | ---: | ---: | ---: |
| Random | 0 | 20.8 | 5 | 0 |
| Heuristic | 76.8 | 200 | 0 | 5 |
| Daughter original | 0 | 9.6 | 5 | 0 |

Daughter survived 10, 10, 11, 7, and 10 pieces respectively. Mean selection
latency was about 472 ms per piece, compared with 1.15 ms for enumeration.
Timings are specific to this run. The heuristic reached the cap in every game;
its ultimate survival is unknown.

This is an unmodified-model **adapter baseline** on a small development suite.
It does not establish general Tetris competence or rule out other adapters.
It establishes a reproducible starting point for later controlled weight edits.
