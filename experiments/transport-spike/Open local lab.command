#!/bin/bash
cd "$(dirname "$0")" || exit 1
if [ ! -d node_modules ]; then
  echo 'Installing the pinned local dependencies...'
  npm ci || exit 1
fi
(sleep 3; open 'http://127.0.0.1:4173/') &
npm run lab
