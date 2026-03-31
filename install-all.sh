#!/usr/bin/env bash


cd "$(dirname "$0")" || exit

mkdir -p ~/.local/bin

cd ownhost || exit
bun run build.ts
cp out/ownhost ~/.local/bin
cd .. 

echo "Built and installed ownhost"


cd brp || exit

bun run build.ts

cp out/brps ~/.local/bin
cp out/brpc ~/.local/bin

echo "Build and installed brps and brpc"
