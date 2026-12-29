#!/bin/sh
# Starts as root to prepare the volume and host key, then runs the relay unprivileged.
set -eu

: "${OWNHOST_RELAY_HOST_KEY_PEM:?Set the relay host key secret}"
: "${OWNHOST_RELAY_TOKEN:?Set the relay token secret}"

umask 077
OWNHOST_RELAY_HOST_KEY=/run/ownhost-relay-host-key
printf '%s\n' "$OWNHOST_RELAY_HOST_KEY_PEM" > "$OWNHOST_RELAY_HOST_KEY"
unset OWNHOST_RELAY_HOST_KEY_PEM
export OWNHOST_RELAY_HOST_KEY
chown bun:bun "$OWNHOST_RELAY_HOST_KEY"
chown -R bun:bun "$(dirname "$OWNHOST_RELAY_STATE")"

exec setpriv --reuid=bun --regid=bun --init-groups --no-new-privs \
    bun --no-env-file packages/proxy/managed.ts
