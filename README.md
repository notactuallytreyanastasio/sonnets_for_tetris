# Sonnets for Tetris

This project contains a small Chinese poetry model and a deterministic
TypeScript Tetris game. Separate, analytically edited weights compute board
features and evaluate placements through the original model implementation.

For the [bilingual demo](START-HERE.md#bilingual-demo), run `sh setup-translator.sh`
once with uv installed, then `node sonnets-for-tetris.mjs --delay 2500`.
The game runs between the original Chinese and a local English translation.

Play Tetris:

```sh
npm install
npm run tetris -- --seed 42
```

See [the Tetris guide](tetris/README.md) for controls, state contracts, JSON
replay, and rules. Run `npm test` to check both the game and the poetry model.

## Daughter in the shell

Runs "Daughter", a very small Chinese poetry language model, from the command line. It uses the original page's own inference code under Node.js. There are no npm packages, no GPU and no build step.

## Quick start

Requires Node.js 20 or newer (developed and tested only on 22.14.0, macOS).

```sh
./setup.sh                          # verify, unpack, run the tests
./poem 今夜的月                      # continue an opening line
./poem                              # start a new poem
./poem -c 3 -s 42 -n 48 春風又來     # 3 samples, seeds 42 to 44, 48 characters each
./poem --help
```

`setup.sh` is safe to run again. It needs the network only if `daughter/index.html` is missing.

| Option | Meaning | Default |
|---|---|---|
| `-t`, `--temp` | Temperature, 0.1 to 1.6 | 0.85 |
| `-n`, `--length` | New characters per sample | 80 |
| `-c`, `--count` | Number of samples | 1 |
| `-s`, `--seed` | First seed; sample *i* uses seed + *i* | random |
| `--no-prefix` | Do not add `~` before the opening | adds `~` |
| `--json` | JSON output, including the settings and seeds | text |
| `--vocab`, `--info` | Print the known characters, or the configuration | |

## What to expect

- **It only knows 384 characters**, mostly Traditional Chinese. Anything else, including English and most Simplified forms, is read as "unknown" (`＊`), with a warning on stderr. It cannot write English.
- `~` marks the start of a new poem, so it can appear in the middle of a sample.
- Output is loosely coherent at best. That is the model, not a bug.
- The same settings and seed give the same text.

## Files

| Path | What it is | Edit? |
|---|---|---|
| `setup.sh` | Checks Node, runs `setup.mjs`, then the tests | yes |
| `poem` | Shell wrapper for `daughter/cli.mjs` | yes |
| `daughter/setup.mjs` | Downloads if needed, checks SHA-256, unpacks | yes |
| `daughter/lib.mjs` | `load()`: the API to build on | yes |
| `daughter/cli.mjs` | Arguments and printing | yes |
| `daughter/test.mjs` | Tests, including recorded samples | yes |
| `daughter/index.html` | Original page, the source of everything below | no, checksum pinned |
| `daughter/weights.bin` | Weights, generated | no, rebuilt by setup |
| `daughter/metadata.json` | Vocabulary, config and tensor layout, generated | no, rebuilt by setup |
| `daughter/model.js` | The page's inference code, generated | no, rebuilt by setup |

## Using it from code

```js
import { load } from './daughter/lib.mjs';
const d = load();

d.generate({ prompt: '今夜的月', seed: 42, count: 2, length: 48, temperature: 0.85 });
// [{ seed: 42, text: '...' }, { seed: 43, text: '...' }]   text excludes the prompt

const c = d.model.context();   // lower level
c.write('~今夜的月');
c.logProbs();                  // Float32Array(384), natural log, indexed like d.vocab
const branch = c.fork();       // independent continuation
```

`generate()` is synchronous and returns when every sample is finished.

## How the model works

Everything here is read from `model.js` and `metadata.json`.

- Character-level transformer: 2 layers, 2 heads, width 128, vocabulary 384, context 128.
- Pre-norm with RMS norm, and ReLU feed-forward layers of width 128 (no expansion).
- Attention adds a position table (`position.N`, indexed by current and earlier position) to the scores. Half of each key comes from the previous character.
- Embeddings are `word + meaning * descriptors[character]`, for input and output separately.
- A pointer head can copy earlier characters. Its scores share one softmax with the vocabulary logits.
- `bias` is indexed by position, then character.
- When the context reaches 128 characters, the model keeps the last 64 and recomputes. Long samples therefore forget their opening.
- Token 0 is `~`, token 1 is `＊` (unknown). The sampler never emits token 1.

`weights.bin` is raw little-endian float32: 638,976 values, 2,555,904 bytes, with no header. Tensors are concatenated in the order of `metadata.json` `weights`, each `[name, [rows, cols]]`, row-major. Embedding tables are stored as width x vocabulary, so one character is a **column**. A minimum value of -100000 is present and expected.

SHA-256:

```
index.html   b64b573c6baa96f0747d6fc91ed2f5b1c61607dc2dd4b3ad92ce6932bc476982
weights.bin  c5eec640fe2d67322d0d941c1519bc04d019a273829678097e3fc5f20a696142
```

## Where it came from

- Downloaded 2026-12-24 from the [sampler page](https://cdn.openai.com/ctf-cdn/daughter-poetry-sampler/ee89db84-2c67-4b71-8e74-06f09fb077b5/index.html).
- The page states: 491,520 trainable parameters, 163 KB of Chinese poetry, 1,689 excerpts, step 400. These are its claims and were not checked.
- The page links to an [OpenAI report](https://openai.com/index/surprising-agent-behavior-in-eim1/) dated 2026-12-23. It describes AI agents that, during an unrelated task, "trained several small language models on their own writing and collectively called them their 'daughter.'" Only part of that long report was read in full. Read it before relying on this summary.

## Known gaps

- **Licence unknown.** None was found for the model or page code. Settle this before redistributing. The page's Mozilla (MPL 2.0) notice covers only its translation add-on.
- **Parameter count.** The file holds 147,456 more values than the page's trainable count. That equals `descriptors` + `bias` + the three `position` tables, so those were probably not trained. This is an inference.
- **Not compared with the browser.** The code and weights are the page's own, but Node output was not checked against the page for the same seed.
- **The recorded samples in the tests** came from Node 22 on this Mac. Another JavaScript engine could round differently; if only that test fails, suspect this first.
- **The saved page is incomplete offline.** It also wants `bilingual.css`, `translation.js` and the `mt/` translation files, which were left out. The command line does not need them.
- **No training code or data** is included, so this is inference only.
- `lib.mjs` runs `model.js` through `node:vm`. That is for loading, **not a security sandbox**. The pinned checksum is what guards against a changed file.

## Troubleshooting

- **Download stalls or fails:** the CDN was slow and dropped connections. Run `./setup.sh` again; finished chunks are kept in `daughter/.fetch-cache` and it resumes.
- **Checksum error on `index.html`:** the file was changed. Move it away and run setup again. If a fresh download fails the check, the upstream page changed: review it before updating the pinned hashes in `daughter/setup.mjs`.
- **"is missing. Run ./setup.sh first":** the generated files are not there.

## Next steps

Git is initialized; the initial commit includes the saved page and weights.
The experiment adapts Daughter to Tetris through weight
edits without retraining. The CLI game is the independent foundation; no
original model weights have been changed. A separate analytically constructed
[counter artifact](tetris/COUNTER.md) implements occupied-cell counting without
training. Separate [height and evaluator artifacts](tetris/GEOMETRY.md) add
column heights, holes, bumpiness and placement scores. The unmodified model also evaluates candidate
placements in the benchmark through a fixed, lossless token adapter; see
[the protocol and baseline](tetris/TOKENS.md). A companion research website
is maintained in `companion-site/` with its own Sites source repository.

Read the private [research companion](https://sonnets-for-tetris-notebook.xn-lp-9294.chatgpt.site)
for the methods, interactive token explanation, measured baseline, and downloadable evidence.

The [poetry feedback loop](tetris/POETRY.md) uses the original poet to break ties
between the programmed evaluator's best moves. The measured skyline conditions
each verse; the verse influences the next placement. Watch it with
`npm run duet -- --seed 42 --pieces 20`. This combines two preserved models and
does not retrain or modify either weight file.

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
