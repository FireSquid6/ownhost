---
title: Troubleshoot Ownhost
description: Diagnose installation, authentication, launch, relay and backup issues.
---

In the dashboard, start with **Overview → Needs attention**. Follow the job or console link, or open **Events** and filter by server and severity. From the CLI, use `ownhost status`, `ownhost events list`, and `ownhost jobs get JOB_ID`. For launch errors, use `ownhost logs ID` or the dashboard console. Remove credentials, tokens, invite codes and private keys before sharing logs.

## The installer or CLI does not run

- `command not found`: confirm `~/.local/bin/ownhost` exists and put `~/.local/bin` on your `PATH` in each shell. If the installer fails, note its error rather than running it as root.
- Unsupported OS, architecture or libc: check `uname -sm` against [the prerelease targets](../install/#before-you-start). A Linux glibc build is not the native musl build Alpine expects.
- Process supervision or backup dependency missing: check `perl -v` and, for backups, `restic version` as the runtime user. Install missing tools and ensure the runtime can find them on its `PATH`.

## I cannot sign in or connect locally

- Start `ownhost runtime` as the same user and with the same data root used by `init`. If initialization was refused, check for a nonempty directory or missing explicit EULA consent; don't delete an existing root to get past this.
- A stale remote profile can point the CLI away from your socket. Unset `OWNHOST_URL` and `OWNHOST_TOKEN`, then run `ownhost --local users list`. Use `ownhost --local users reset ID` to set a new account password.
- Open `http://127.0.0.1:8787` on the machine running Ownhost. From another machine, use the [SSH tunnel](../install/#sign-in-privately). If you changed the admin listener, restart Ownhost and use the new URL.

## A server will not start

- Check the start job and console. The first launch can spend time preparing Java, and Java preparation counts toward the startup timeout. Verify that the selected Java major exists for your platform and meets your loader's requirements. An explicit `javaPath` must point to a runnable executable on the runtime host.
- Check **Launch** and the files under `data/`. Paths to JARs and args files are relative to the configured working directory. Make sure a manual archive actually provided the expected files, or [install on an empty target](../software/#install-server-software). Old flake launch settings must be replaced explicitly.
- Ownhost's default readiness check expects a Minecraft Java status response. A log line alone doesn't make the server ready. If you've disabled status or run a compatible custom listener, choose `readiness: tcp` knowingly; it won't verify the game protocol or track player counts.
- If the assigned port is busy, inspect what owns it. After an abrupt runtime restart a process lease can be held while the old launcher shuts down. Retry after cleanup rather than removing the lease or killing an unverified PID.

## A public route does not connect

1. Join the game's `127.0.0.1:PORT` locally before debugging the relay. Check the exact advertised hostname and try from an external network.
2. Confirm DNS points to the VPS with proxying disabled, and only publishes reachable addresses. Verify the VPS firewall and listener ports.
3. Check `ownhost status` at home and the relay logs on the VPS. Compare the pinned fingerprint against the trusted VPS host key, and check that the authorized client public key matches the private key at home. Don't disable host-key checks.
4. Check that a game server is running and its hostname is unique. For HTTPS, verify the certificate covers the route, the service is listening on the configured home loopback port, and the request uses the intended hostname. Use the private dashboard tunnel if public admin is off; ordinary public HTTPS routes don't turn it on.

## A backup is missing or a restore looks wrong

Check the destination-specific job result, repository permissions, credentials, and password file. Run `ownhost backups preview ID` to find omitted world paths. If snapshots seem missing after pinning, refresh the list, and check that the original backup namespace and server ID still match. Don't prune to diagnose a missing snapshot. For live save failures and safe restore procedures, see [backups and restores](../backups/).

If the issue persists, report the Ownhost release, OS and architecture, command or dashboard action, and redacted job/console output in [GitHub Issues](https://github.com/FireSquid6/ownhost/issues).
