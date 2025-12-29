#!/usr/bin/env bash

cd "$(dirname "$0")" || exit
cd .. || exit

bun build ./src/index.ts \
  --compile \
  --outfile ./bin/hostcontrol \

echo "Binary created at: bin/hostcontrol"
