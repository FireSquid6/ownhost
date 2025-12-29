#!/usr/bin/env bash


cd "$(dirname "$0")" || exit


# the `--network host` just puts all ports out there. This is what we want
docker run --network host frp-server
