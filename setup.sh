#!/bin/sh
# Prepare the Daughter model and check that it works. Safe to run again.
set -eu
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "setup: Node.js 20 or newer is required (developed on 22.14.0)" >&2; exit 1
fi
if [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  echo "setup: Node.js 20 or newer is required, found $(node --version)" >&2; exit 1
fi
node daughter/setup.mjs
node --test daughter/test.mjs
echo
echo "Ready. Try: ./poem 今夜的月"
