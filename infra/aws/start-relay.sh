#!/bin/bash
set -euo pipefail

if [[ ! -s "$OWNHOST_RELAY_HOST_KEY" ]]; then
    printf '%s\n' 'Relay host key missing or empty; restore or provision it before starting.' >&2
    exit 1
fi

OWNHOST_RELAY_TOKEN=$(aws ssm get-parameter --name "$OWNHOST_RELAY_TOKEN_PARAMETER" \
    --with-decryption --query 'Parameter.Value' --output text)
if [[ -z "$OWNHOST_RELAY_TOKEN" ]]; then
    printf '%s\n' 'Relay token is empty.' >&2
    exit 1
fi
export OWNHOST_RELAY_TOKEN
exec /usr/local/bin/bun --no-env-file packages/proxy/managed.ts
