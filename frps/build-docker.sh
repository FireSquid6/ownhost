#!/usr/bin/env bash


cd "$(dirname "$0")" || exit

docker build \
  --build-arg FRP_VERSION=0.61.1 \
  --build-arg AUTH_SERVER_URL=http://auth.mydomain.com:8000 \
  -t frp-server-us-east .
