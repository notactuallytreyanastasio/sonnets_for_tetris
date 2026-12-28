# Start here

Requires Node.js 20 or newer. Tested on Node 22.14.0 on macOS.

Run from a terminal on macOS, Linux, or Windows:

    node sonnets-for-tetris.mjs

No npm install, network connection, or adjacent weight files are needed for the
runner. You can copy just that one .mjs file to another computer with Node.
It embeds the compiled game, original inference code, metadata, original poetry
weights, and geometry evaluator weights. It verifies them, extracts into a private
temporary directory, and removes that directory on normal completion or Ctrl-C.

The board animates the selected controls beside the current generated verse.
# is settled, @ is falling, and + is the landing preview. Ctrl-C stops.
Use a UTF-8 terminal with Chinese character support for the poetry.

    node sonnets-for-tetris.mjs --seed 2000 --pieces 500 --delay 1000
    node sonnets-for-tetris.mjs --seed 42 --pieces 20 --plain --delay 0
    node sonnets-for-tetris.mjs --seed 42 --pieces 20 --json > game.jsonl
    node sonnets-for-tetris.mjs --help

The primary heuristic was programmed into a separate copy of Daughter's weights.
The original Daughter generates 28 characters per turn and ranks tied skylines
after that text. Two preserved models cooperate. There is no retraining or claim
that poetry taught the heuristic. These are simplified placement rules without
automatic gravity; the action animation shows the actual executable move path.

## Bilingual demo

Run `node sonnets-for-tetris.mjs --delay 2500` in a UTF-8 terminal, ideally
80 columns by 24 rows or larger. Chinese appears on the left, the board in
the center and English on the right. Below 65 columns English moves below
the board. Press Ctrl-C to stop.

On a fresh checkout or extracted ZIP, run `sh setup-translator.sh` once
from the project root (macOS or Linux with uv, curl, shasum and unzip).
This downloads the Argos Chinese–English 1.9 model and installs a private
Python environment in `.translator`. After setup, all translation runs
offline. Keep the project folder together for bilingual mode.

The local translator uses OpenCC to simplify a copy of each line and
CTranslate2 to run OPUS-MT in int8 on CPU. Translations of fragments or
repetition can be loose. English never affects moves or JSON records.
Use `--no-translation` for the original display. The standalone script
also uses that display when the translator is absent.

Model credit: Jörg Tiedemann and Santhosh Thottingal, *OPUS-MT — Building
open translation services for the World* (EAMT 2020), CC BY 4.0, packaged
by Argos Translate.

## What is in the ZIP

- The self-contained runner above.
- Original Daughter files, including weights.bin, model.js, metadata and sampler.
- All three separate edited weight artifacts: occupancy, heights, evaluator.
- TypeScript source, compiled modules, tests, package lock and documentation.
- Benchmark reports, raw poetry decisions, failed-run evidence and decision graph.
- The research website's static files under companion-site/dist.
- MANIFEST.json: SHA-256 and size of every other file in the ZIP.

No node_modules, Git history, credentials, local databases or tool caches are
included. The base game uses Node built-ins only. Development/testing from source
uses npm ci, then npm test. Rebuild this release with npm run package.

See tetris/POETRY.md for the protocol and limitations, and README.md for model
provenance and the existing licensing notes.
