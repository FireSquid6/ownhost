# Ownhost CLI

Run `ownhost <command>` from a built installation, or `bun packages/cli/index.ts <command>` from a workspace with its locked dependencies installed. Use `--help` on any command or group.

## Connection and output

- With no remote credentials or selected profile, the CLI uses the owner-only `ownhost.sock`. The installation root is `--data-dir`, then `OWNHOST_DATA_DIR`, then `~/ownhost`. `--local` overrides a stored default profile for recovery; unset any explicit remote environment credentials first.
- Log in with `ownhost login --url https://admin.example.org --email admin@example.org --password-file -`. Pipe the password to stdin from your secret provider; a regular local file or a masked terminal prompt also works. An invitation adds `--code CODE` to `login`. Never use public plaintext HTTP: it exposes credentials in transit.
- The CLI stores profiles under `$OWNHOST_CONFIG_DIR`, `$XDG_CONFIG_HOME/ownhost`, or `~/.config/ownhost`, in that order. The directory is owner-only (`0700`); files are created with `0600`. A login without `--profile` selects its profile by default. Use `login --profile NAME` to save a separate profile without switching, `profiles use NAME` to switch the default, and `profiles local` to switch the default to the socket. `logout` revokes the stored session; `profiles remove NAME --yes` only forgets it locally. If you remove the selected profile, explicitly select another one or local access.
- Automation uses `OWNHOST_URL` plus `OWNHOST_TOKEN`, or `--url` plus `OWNHOST_TOKEN`. The URL must be an HTTP(S) origin. Explicit credentials conflict with `--profile` and `--local` and never fall back to the socket. A `--url` that conflicts with `OWNHOST_URL` is rejected rather than sending the token to a different host. Login never prints the saved token. `tokens create` prints the issued API token once; `users invite` prints the one-time join code. Keep both out of logs.
- Results go to stdout (normally YAML); diagnostics and prompts go to stderr. `--json` emits one JSON value or JSON Lines for streams. Errors use `{"error":{"message":"...","code":2}}` on stderr. JSON mode never prompts. Use explicit flags when unattended, notably `--yes` for destructive operations. Raw binary downloads go to stdout unless `-o PATH` is given; `--json` requires `-o PATH` and emits a path acknowledgement.

| Exit | Meaning |
| --- | --- |
| `0` | Success; for `--detach`, the job was accepted, not necessarily successful |
| `1` | Connection, filesystem, or other operation failure |
| `2` | Usage error, input rejected by the API, or confirmation missing/refused |
| `3` | Authentication or access denied |
| `4` | Job reached a failed, cancelled, or interrupted state; stdout still contains the job record |
| `130` / `143` | Interrupted by SIGINT / terminated by SIGTERM during a stream or job wait |

## Command reference

Each row omits the `ownhost` prefix. Flags in brackets are optional.

| Commands | Purpose |
| --- | --- |
| `init [--email EMAIL] [--password-file PATH\|-] [--accept-eula]` | Initialize one root and its first administrator. Non-interactive use requires all three flags and consent to the [Minecraft EULA](https://aka.ms/MinecraftEULA). |
| `runtime` · `proxy --config PATH` | Run the home runtime or public relay. Stop the runtime with SIGINT or SIGTERM for graceful shutdown. |
| `proxy prepare --host VPS --domain DOMAIN` · `proxy pair 'PAIRING LINE'` | Generate a VPS command, then pin its host key and initiate the tunnel. Pairing replaces the current proxy and disables public admin access. Verify `status` afterward. See [VPS setup](../../docs/proxy-installer.md). |
| `--local proxy tls --dns PROVIDER --email EMAIL --credentials FILE --accept-tos` | Issue or renew a home wildcard certificate using lego v5 DNS-01. Review the [setup and terms](../../cloud/docs/src/content/docs/networking.md#automatic-wildcard-tls-at-home) first. |
| `login [--email EMAIL] [--password-file PATH\|-] [--code CODE]` · `logout` | Sign in or accept an invite; revoke and remove a stored CLI session. Login takes an explicit origin or reuses the profile URL. |
| `profiles list` · `profiles use NAME` · `profiles local` · `profiles remove NAME --yes` | List, select or forget stored credentials. |
| `users list` · `users invite` · `users reset ID [--password-file PATH\|-]` · `users delete ID --yes` | Manage administrator accounts. Use `--local` for recovery. |
| `sessions list` · `sessions revoke ID --yes` · `tokens list` · `tokens create NAME` · `tokens revoke ID --yes` | Manage CLI/browser sessions and named API tokens. |
| `status [--follow]` · `events list [--follow]` | Read current telemetry, proxy and backup status, or recent severity-tagged activity. |
| `config get` · `config export` · `config apply -f PATH\|-` · `config set FIELD YAML_VALUE` | Read or validate/replace global YAML. |
| `servers list` · `servers get ID` · `servers export ID` · `servers apply ID -f PATH\|-` · `servers set ID FIELD YAML_VALUE` | Inspect servers and their YAML settings. |
| `servers create ID [--template TEMPLATE] [--name NAME] [--memory-mb MIB] [--hostname LABEL] [--port PORT]` · `servers delete ID --yes` | Create an empty server or copy a template into it, or delete a server. |
| `templates list` · `templates get ID` · `templates export ID` · `templates apply ID -f PATH\|-` · `templates set ID FIELD YAML_VALUE` | Inspect templates and their YAML settings. |
| `templates create ID [-f PATH\|-]` · `templates delete ID --yes` | Create a template with optional YAML defaults, or delete one. |
| `servers start ID [--detach]` · `servers stop ID [--detach]` · `servers restart ID [--detach]` | Submit lifecycle jobs. |
| `software install ID TYPE [--template] [--minecraft VERSION] [--version VERSION] [--detach]` | Install `vanilla`, `paper`, `fabric`, `forge`, `neoforge` or `modrinth` on an empty target. For Modrinth, supply exactly one of `--project SLUG_OR_URL`, `--file REMOTE_PATH` or `--upload LOCAL_PATH`. |
| `modrinth search [QUERY]` | Search Modrinth modpacks. Omit the query to browse popular packs. |
| `java list [--check]` · `java install MAJOR [--update] [--detach]` · `java remove MAJOR --yes` | Manage shared Java, see which servers/templates use it, and optionally check for updates. |
| `cache info` · `cache clear --yes` | Show the size and file count of the shared download cache, or clear it. |
| `jobs list` · `jobs get ID` · `jobs wait ID [--follow]` · `jobs cancel ID` | Inspect or cancel persistent jobs. By default, commands that submit jobs wait for the terminal result. Progress bars go to stderr in human mode. Use `jobs wait ID` to watch a detached or automatic start job, or add `--follow --json` for a JSON Lines stream. Disconnecting does not cancel a job. |
| `console ID` · `exec ID COMMAND` · `logs ID [--follow]` | Replay and follow console output; forward one command or each stdin line. Quote a multiword `COMMAND` as one argument. Delivery is not a command response. |
| `files list ID [PATH]` · `files mkdir ID PATH` · `files delete ID PATH --yes` | Browse and manage server files. Add `--template` to target a template. All remote paths are relative to the server/template root. |
| `files move ID PATH DEST` · `files copy ID PATH DEST` · `files compress ID PATH DEST` · `files extract ID ARCHIVE DEST` | Move/rename, copy, compress or extract; `--template` works on all four. |
| `files download ID [PATH] [-o PATH]` · `files upload ID PATH SOURCE [--extract]` | Stream binary files, tar.gz directories, and raw configuration. `SOURCE` is a local file or `-` for stdin; `--extract` consumes a tar.gz. `get`/`put` are aliases and `--template` works on both. |
| `properties get ID` · `properties set ID KEY VALUE` | Edit saved properties; for raw text use `files get/put ID data/server.properties`. Minecraft may require a restart to load saved changes; Ownhost manages binding and port. |
| `players list ID --list LIST` · `players add ID --list LIST -f PATH\|-` · `players edit ID KEY --list LIST -f PATH\|-` · `players remove ID KEY --list LIST` | Read/write saved Minecraft player lists. `LIST` is `whitelist`, `ops`, `banned-players` or `banned-ips`. Entries are YAML/JSON objects in Minecraft’s format; `KEY` is a UUID or an IP for `banned-ips`. |
| `backups preview ID` · `backups list ID [--destination DEST]` · `backups create ID [--destination DEST] [--detach]` · `backups prune ID [--destination DEST] [--detach] --yes` | Inspect backup selection or snapshots, run a manual backup or apply retention. List/create/prune use all configured destinations if omitted. |
| `backups pin ID SNAPSHOT --destination DEST` · `backups unpin ID SNAPSHOT --destination DEST` | Protect a snapshot from pruning or restore normal retention. |
| `backups browse ID SNAPSHOT [PATH] --destination DEST` · `backups download ID SNAPSHOT [PATH] --destination DEST [-o PATH]` | Browse or download snapshot contents without mutating the server. |
| `backups restore ID SNAPSHOT [PATH] --destination DEST --yes [--new-id NEW [--template TEMPLATE]] [--detach]` | Restore in place to a stopped server, or clone into a new server. Check the job result before launching or publishing the clone. |

### Install software and configure launch

Install on a stopped server or template whose `data/` directory is empty. Ownhost writes the launch settings; this does not update an existing installation. `--minecraft` is required except for Modrinth. Omit `--version` to select the latest compatible release, or supply a loader version/build or a Modrinth version ID.

```sh
ownhost servers create survival --memory-mb 4096
ownhost software install survival paper --minecraft 1.21.1
ownhost templates create pack
ownhost modrinth search 'adventure'
ownhost software install pack modrinth --template --project 'https://modrinth.com/modpack/PROJECT'
ownhost servers create adventure --template pack
```

For a local `.mrpack`, replace `--project` with `--upload ./pack.mrpack` (or `--upload -` for stdin). The CLI uploads it to a unique `install-*.mrpack` path outside `data/`. The upload remains on the target for retries; after the job finishes, use `files list` and `files delete` to find and remove it if you no longer need it. For a pack you already uploaded, pass `--file pack.mrpack` with its target-relative path outside `data/`.

For a manual install, upload your JAR to `data/` and use `servers set ID launch` to replace the launch mapping (or edit it with `servers apply`). The same commands work on `templates`. Java defaults to `auto`: Ownhost picks a major from `minecraftVersion` and installs managed Java on demand. Set `launch.java` for an explicit major or `launch.javaPath` for an existing absolute executable path **on the runtime host**. External Java takes precedence and is not listed by `java list`.

```sh
ownhost servers create manual
ownhost files upload manual data/server.jar ./server.jar
ownhost servers set manual launch '{mode: jar, jar: server.jar, minecraftVersion: "1.21.1"}'
```

Use `mode: args` with `argsFile` for a Java argument file. Both Java modes use the configured heap, apply `jvmArgs` and default to `nogui` when `args` is empty. `cwd` defaults to `data/`; `jar` and `argsFile` are relative to `cwd`. Use `mode: custom` with `executable`, `args` and optional `env` for a direct launch without a shell. Launch settings support `{java}`, `{memory}` (MiB), `{port}`, and `{serverDir}` (the absolute `data/` path). Custom mode does not resolve Java unless `{java}` is used.

### Configuration and transfer examples

`get` and `export` return the whole YAML mapping. `set` reads that mapping, changes one dot-delimited field (including numeric array indices), and sends it back for validation. Use `apply -f -` for whole-file provisioning including keys containing literal dots, array replacement, and removal of optional keys. Avoid concurrent read/modify/apply edits: the API currently does not provide a compare-and-swap revision. Config changes do not silently restart Minecraft or Ownhost. Restart Ownhost after applying admin listener changes; restart affected Minecraft servers for changes requiring a process reload.

```sh
ownhost config export > config.yaml
ownhost config apply -f - < config.yaml
ownhost servers set survival memoryMB 8192
ownhost servers set survival minecraft.hostname survival
ownhost servers set survival http '[{hostname: map, port: 8123}]'
ownhost files download survival data -o survival-data.tar.gz
tar -C ./template-data -czf - . | ownhost files upload fabric data - --template --extract
ownhost backups create survival --detach --json
ownhost jobs wait JOB_ID --follow --json
```

Use global `domain`, `proxy`, `admin`, and `tls` settings for relayed/public administration, and per-server `minecraft.hostname` and `http` for public routes. Public admin forwarding is **off by default** and requires TLS at home. Configure and restart the home admin listener before enabling `proxy.exposeAdmin`. Keep credentials and TLS/backup secrets in referenced files, not directly in YAML. Prefer private admin access even when publishing game and HTTP routes: a compromised relay can still disrupt traffic or attempt impersonation.

`logs --follow` and `console` start with bounded replay and follow live records. Without console log cursors, overlap around initial subscription can repeat a record, and a reconnect does not guarantee delivery of records emitted during a disconnect. Use `files download` for durable historical log files. `console` closes on stdin EOF; neither EOF nor disconnect stops Minecraft.

## CLI verification

From the workspace root, run `bun test packages/cli`. Tests launch the actual CLI executable entry point against in-process Bun fixtures on a temporary Unix socket and loopback HTTP/WebSocket listeners. They check local vs explicit remote routing, the EULA gate without accepting it, profile modes, default vs named credentials, logout and denied access, YAML stdin/apply, destructive confirmation, jobs and progress, Java/cache and software-install requests, Modrinth discovery/upload, console and binary transfers. The fixtures use synthetic credentials and release their ports and temporary roots on completion. No running installation, relay, Minecraft, or backup provider is needed.

This verifies command wiring and the typed client transport. The packaged build and embedded web assets, platform matrix, provider downloads, real JVM/Minecraft launches, Restic providers, VPS routing/TLS and real Minecraft restore are integration/release checks, not covered by this fixture suite.
