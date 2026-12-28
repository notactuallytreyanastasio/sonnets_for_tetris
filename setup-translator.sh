#!/bin/sh
set -eu
cd "$(dirname "$0")"
uv venv --allow-existing --python 3.12 .translator
uv pip install --python .translator/bin/python ctranslate2==4.9.5 sentencepiece==0.2.3 opencc-python-reimplemented==0.1.7
archive=$(mktemp)
trap 'rm -f "$archive"' EXIT
curl -fLsS --retry 2 https://argos-net.com/v1/translate-zh_en-1_9.argosmodel -o "$archive"
echo "62e7af5a3a48b530e47b7b3e5c78c2de79073ecd815750d2bf3ab35b4a67da2d  $archive" | shasum -a 256 -c -
unzip -qo "$archive" -d .translator
echo 'Ready. Run node sonnets-for-tetris.mjs'
