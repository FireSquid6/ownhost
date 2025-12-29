#!/usr/bin/env bash


cd "$(dirname "$0")" || exit


cd ownhostd || exit
go build .

cp ownhostd ~/.local/bin/
cd ..
echo "Built and installed ownhostd"


# cd mcserver || exit
# ./build-all-versions.sh
# cd ..

cd cli || exit
./build.sh
cp bin/ownhost-cmd ~/.local/bin

echo "Built and installed ownhost-cmd"
