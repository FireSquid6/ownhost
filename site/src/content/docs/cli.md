---
title: Administer with the CLI
description: Connect over a local socket or HTTPS, manage servers and jobs, and automate with JSON output.
---

Run `ownhost <command> --help` for the available options. While the runtime runs, the CLI defaults to the owner-only `ownhost.sock` under `--data-dir`, `OWNHOST_DATA_DIR`, or `~/ownhost` (in that order), unless you've selected a remote profile or supplied explicit remote credentials.

## Connect and recover access

The local socket doesn't need a browser login. If you've forgotten an account password, run these as the runtime's OS user. Unset any explicit remote credentials first:

```sh
ownhost --local users list
ownhost --local users reset ID
```

To connect remotely, use an HTTPS origin, or use loopback HTTP through a trusted SSH tunnel. Omit `--password-file` for a masked prompt; `--password-file -` reads from stdin.

```sh
ownhost login --url https://admin.example.org --email admin@example.org
ownhost profiles list
ownhost profiles local
```

`login --profile NAME` saves another profile without switching; `profiles use NAME` selects it. `logout` revokes the saved session, whereas `profiles remove NAME --yes` only removes local credentials. Profiles live under `OWNHOST_CONFIG_DIR`, then `$XDG_CONFIG_HOME/ownhost`, then `~/.config/ownhost`.

`ownhost users invite` issues a one-time join code valid for 15 minutes. Share it privately. The recipient can register in the browser or use `login --code CODE`. Ownhost does not send an email. Only invite people you trust with the runtime user's shell access.

## Everyday commands

| Command | Use |
| --- | --- |
| `ownhost status` · `ownhost events list` | Check host, relay, backup and recent activity; add `--follow` for streams. |
| `ownhost servers list` · `ownhost servers get ID` | Find servers and inspect their settings. |
| `ownhost servers start ID` · `ownhost servers stop ID` · `ownhost servers restart ID` | Submit lifecycle jobs. |
| `ownhost logs ID --follow` · `ownhost console ID` | Follow logs or attach to the live console. Neither disconnect nor stdin EOF stops the server. |
| `ownhost exec ID 'say Server restart soon'` | Deliver one command. Success reports delivery, not a Minecraft response. |
| `ownhost files download ID data -o server-data.tar.gz` | Download a directory as a tar.gz archive. |
| `ownhost files upload ID data/server.jar ./server.jar` | Upload to a target-root-relative path. Add `--template` for template operations. |

Use `ownhost config export > config.yaml` and `ownhost config apply -f config.yaml` to edit and validate global YAML. For a server, use `servers export ID` and `servers apply ID -f FILE`. `set FIELD YAML_VALUE` changes a dot-separated path by reading and reapplying the mapping, so avoid concurrent edits. The runtime atomically replaces managed YAML. Restart the runtime after out-of-band configuration edits or admin listener changes; restart a server for launch changes.

## Jobs, JSON and API tokens

By default, commands that submit a job wait for it to finish. `--detach` returns once the job is accepted; inspect the result rather than treating acceptance as success. A disconnected client doesn't cancel the job.

```sh
ownhost servers start survival --detach --json
ownhost jobs wait JOB_ID --follow --json
```

Use `ownhost tokens create NAME` to create a named API token. It is printed once: store it in a secret provider and keep it out of logs. Automation can set `OWNHOST_URL` and `OWNHOST_TOKEN`; these credentials don't fall back to local access and conflict with `--profile` or `--local`. Revoke unused tokens with `ownhost tokens revoke ID --yes`.

Without `--json`, results are normally YAML. With it, results go to stdout as JSON (JSON Lines for streams), while diagnostics and structured errors go to stderr. JSON mode never prompts; pass `--yes` for destructive operations and `-o PATH` for binary downloads.

| Exit | Meaning |
| --- | --- |
| `0` | Success, or job accepted when detached. |
| `1` | Connection, filesystem or other operation failure. |
| `2` | Usage or input error, or confirmation missing/refused. |
| `3` | Authentication or access denied. |
| `4` | Job failed, was cancelled, or was interrupted. |
| `130` / `143` | A stream or job wait was interrupted by SIGINT / SIGTERM. |

See the [full CLI command reference on GitHub](https://github.com/FireSquid6/ownhost/blob/main/packages/cli/README.md) for all flags, including player lists and snapshot operations.
