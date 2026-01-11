#!/usr/bin/env bash


cd "$(dirname "$0")" || exit

cd ownhost
bun run build.ts
cp out/ownhost ~/.local/bin
cd .. 

echo "Built and installed ownhost"


cd 
