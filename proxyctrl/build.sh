#!/usr/bin/env bash


cd "$(dirname "$0")" || exit
mkdir -p ./bin

bun build ./src/app.ts --compile --outfile ./bin/proxyctrl
