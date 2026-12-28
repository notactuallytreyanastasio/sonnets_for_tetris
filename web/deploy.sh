#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm test
node dist/tetris/package-cli.js
cp releases/sonnets-for-tetris.mjs .
unzip -p releases/sonnets-for-tetris-portable.zip sonnets-for-tetris/MANIFEST.json > MANIFEST.json
host=${DEPLOY_HOST:-root@5.161.181.91}
dir=/opt/sonnets-for-tetris
ssh "$host" "mkdir -p $dir/web $dir/tetris"
rsync -aR sonnets-for-tetris.mjs tetris/translate.py web/Dockerfile web/compose.yaml web/Caddyfile web/server.mjs web/index.html web/sonnets.png "$host:$dir/"
ssh "$host" "cd $dir && docker compose -p sonnets -f web/compose.yaml up -d --build --wait --wait-timeout 100"
