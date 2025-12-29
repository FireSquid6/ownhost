#!/usr/bin/env bash


cd "$(dirname "$0")" || exit
mkdir -p ./bin

bun build ./src/index.ts --compile --outfile ./bin/ownhost-cmd 
