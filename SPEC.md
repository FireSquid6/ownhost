# Ownhost — initial release specification

**Status:** agreed product direction, not an implementation report. See [milestones and acceptance checks](MILESTONES.md) and [deferred features](DEFERRED.md).

## 1. Purpose and boundaries

Run multiple Minecraft Java Edition servers on a machine you own. Manage them locally, over a private network such as Tailscale, or optionally through a VPS. Players can join by hostname without learning a home service address or requiring inbound internet ports on the home router.

One installation has **one home runtime and zero or one proxy**. The runtime works without a proxy. This is a personal tool, not a hosting marketplace or a multi-tenant sandbox. All administrators are equally trusted to execute arbitrary code on the host, including through custom launch commands and mods. Players, public HTTP clients, and the proxy are not administrators.

A typical workflow: initialize the host once, create a Fabric template, copy it into a server, assign `survival` and an 8 GiB heap, start it, and inspect its console. Publish `survival.mc.jdeiss.com` for players while keeping administration private. Schedule snapshots and restore one into a separate test server without touching the original.

## 2. Runtime and distribution

Use a TypeScript/Bun workspace with four application packages and a shared library:

| Package | Responsibility |
| --- | --- |
| `runtime` | Process ownership, storage, scheduling, routing, tunnel client, Elysia admin API and static web assets |
| `proxy` | Public TCP listeners and reverse tunnel endpoint only |
| `cli` | `ownhost` entry point, local and remote administration, profiles and automation |
| `web` | React/Vite SPA, TanStack Router, Tailwind, shadcn/ui, Lucide and CodeMirror |
| `common` | Shared validation schemas (Zod), types and protocol definitions, not backend implementations |

Ship **one `ownhost` executable** with `init`, `runtime`, `proxy` and admin subcommands. Embed the built SPA; no frontend service. Retain a locked Nix flake, dev shell and runnable package as optional conveniences. Neither Nix nor a system JVM is required at runtime. External tools such as Restic can be supplied separately. Keep platform-specific process supervision, local transport and Java package selection separate from launch configuration. Document verified platforms; native Windows support is deferred.

Use **Elysia + Eden Treaty**, not Covenant RPC. Share typed API contracts with both clients, validate at trust boundaries, stream large binary bodies over HTTP, and use authenticated WebSockets for live updates. Keep business logic behind typed storage interfaces: no Drizzle queries, YAML parsing or database row types in domain logic. Use Bun SQLite with Drizzle and versioned migrations for auth, jobs, events and scheduling state. Live processes, connections and bounded console buffers are in memory. Restic owns snapshot metadata.

## 3. Persistent configuration

Default data root: `~/ownhost`, overridable at initialization and launch. Paths below are relative to that root.

```text
config.yaml
templates/<template-id>/
  template.yaml
  data/...
servers/<server-id>/
  ownhost.yaml
  data/{server.properties,whitelist.json,world/,mods/,config/,...}
java/<major>/...
cache/downloads/...
```

YAML is authoritative for user configuration, not a generated view of SQLite. It must be human-editable and portable. **Every YAML option must also be readable and configurable through both the CLI and web UI**, subject to secret redaction. Support validated reads, updates, export and apply, including CLI stdin. Reject invalid changes before atomic replacement, preserve the last valid state on failure, and report manual configuration errors with file and field context. Document when changes take effect; never silently restart a server to apply them. Keep secret values outside ordinary YAML and exports; use references such as credential and password files.

`ownhost init` establishes the data root, first administrator and explicit one-time acceptance of the Minecraft EULA with a link to its terms. Record acceptance globally and generate `eula=true` for new servers on that authority, not by trusting a template. Never infer consent or overwrite an existing installation on reinitialization.

## 4. Access and trust

- The host OS user has local administrative and account recovery access through an owner-only Unix socket. This privilege must not be reachable through a network transport.
- All network administration requires authentication, including private networks. Default to local access. LAN/Tailscale listeners are explicit. Allow administrator-selected HTTP or HTTPS; plaintext HTTP exposes credentials and sessions to interception. Public admin forwarding is a **separate, default-off** setting.
- Accounts use email as a unique login identifier and Argon2id password hashes. No email delivery or verification. Existing admins issue cryptographically random, single-use, 10-character join codes. Registration consumes a valid code atomically. Use a short expiry (proposed default: 15 minutes) and rate-limit attempts. No open registration.
- Admins manage accounts, reset passwords, and inspect and revoke sessions. Password changes revoke the account's sessions. Store only hashes of opaque session tokens. Browser sessions expire after 30 days of inactivity; use HttpOnly, SameSite cookies, Secure over HTTPS, CSRF protection and WebSocket origin checks. CLI sessions last until revoked. Store CLI credentials in owner-only files.
- Named account-bound API keys are individually revocable and shown only at creation. Never log or re-export secrets. Support `OWNHOST_URL` and `OWNHOST_TOKEN` for automation. A default profile works without flags; `--profile NAME` selects another runtime/user without changing that default. Explicit remote credentials must not silently fall back to privileged local access.

## 5. Servers, templates and processes

Create, list, inspect, modify and delete servers and templates. Confirm destructive operations. Templates can contain arbitrary startup files, mods, worlds and configuration. Creation **copies** a template, assigns fresh identity, routing and port configuration, and does not inherit later edits. Templates contain no live process state. Servers may also start empty. Install Vanilla, Paper, Fabric, Forge, NeoForge or Modrinth packs onto an empty stopped target. Support Modrinth search/browse, project URLs and uploaded `.mrpack` archives. Cache downloads across the installation, expose progress and let admins clear the cache independently. No distribution or modpack upgrades.

Configure `launch` on each server or template. Choose a managed Temurin JDK, an external Java executable or automatic selection (Minecraft 26.1+ → 25, 1.20.5+ → 21, 1.18+ → 17, 1.17.x → 16, older → 8, unknown → 25). Fetch missing JDKs with checksum verification. Updates are manual. Manage installed versions in the console pane and CLI.

Launch a JAR, argument file or arbitrary foreground executable without a shell. Support working directory, environment and argv with `{java}`, `{memory}`, `{port}` and `{serverDir}` substitution. Custom commands need no Java unless they reference it. Pass absolute `OWNHOST_DATA_DIR`, `OWNHOST_PORT` and `OWNHOST_MEMORY_MB`. Java modes apply `-Xmx`; preserve stdin/stdout/stderr and shutdown semantics. Heap allocation is not a hard process limit. Show measured usage separately; warn rather than block when configured demand exceeds physical memory.

- Assign a persistent unused local port from a configurable range, with validated manual overrides. Default Minecraft binding is loopback. Enforce managed port and bind address in `server.properties` before start. Report conflicts instead of starting the wrong service.
- States: `stopped`, `starting`, `running`, `stopping`, `restarting`, `failed`. A spawned process is not ready. Default readiness is Minecraft server-list ping with configurable startup timeout; support configurations with status disabled via an explicit alternative (see §11).
- Ownhost owns process lifetime. Gracefully stop servers on runtime shutdown. Handle failed launches, unresponsive children, crashes and orphan recovery without duplicate processes or signaling unrelated processes.
- Defaults: autostart off, restart `on-failure`, three retries with a 10-second delay. Also support `never` and `always`. Manual stop and runtime shutdown override retries. Reset the retry budget after sustained healthy operation. Record exhausted retries as failures.

## 6. Server administration

**Console.** Stream output to multiple viewers with bounded recent replay. Send commands via stdin, never RCON. Acknowledge delivery, not a guaranteed command response. Support interactive `console`, one-shot `exec`, and `logs --follow`; historical log files remain browsable. The web terminal should follow Fleet's server-side `bun-vt` (TypeScript libghostty port) and `webterm` rendering pattern, not expose a host shell. Keep command drafts scoped to their server.

**Properties and players.** Provide typed controls, descriptions and validation for known properties, arbitrary key/value entries and raw text editing. Preserve unknown keys, comments and formatting where possible. Identify managed values and restart requirements. Provide one player interface for `whitelist.json`, `ops.json`, `banned-players.json` and `banned-ips.json`. Manage membership through the files, not RCON or console-driven CRUD. Support whitelist enforcement via properties. Handle online/offline identities correctly. Distinguish saved edits from what Minecraft has actually loaded; do not silently overwrite a concurrent change.

**Files.** Scope operations to the selected server or template directory, including runtime definitions and YAML. Support browsing, creating, reading, editing, uploading, downloading, copying, moving, renaming, deleting, directory transfers, compression and extraction. Prevent traversal, symlink escapes and unsafe archive entries. Stream transfers, stage incomplete uploads in temporary files and replace atomically on success. No warnings or restrictions solely because Minecraft is running, including for worlds. This does not exempt configuration validation, path containment, or the separate rules for managed restores. Mods are ordinary files.

## 7. Backups and recovery

Use Restic from PATH, with encrypted repositories and machine-readable results. Define reusable local filesystem and S3-compatible destinations globally, including endpoint, bucket and references to credentials/repository passwords. Select one or more per server. Keep snapshots and pruning scoped to the correct server even in a shared repository.

- Configurable includes and excludes. **Default: world directories, mods and configurations only**, including non-default world names. Exclude unrelated logs, caches and launch artifacts by default. Show the effective selection. A snapshot is not necessarily a complete installation.
- Manual and cron-scheduled snapshots, global defaults and per-server overrides. Retain by last/daily/weekly/monthly rules; a snapshot matching multiple rules is retained once. Pinned snapshots survive automatic pruning. Coalesce missed schedules into one catch-up per affected server. Back up stopped servers without starting them.
- One sequential queue for backup work, restores and pruning. Prefer manual backups over scheduled work. Avoid duplicate pending runs. Surface progress and failures per destination. A partial upload is not a successful backup everywhere.
- For a running server, issue `save-off`, then `save-all flush`, and wait for positive confirmation before reading files. Run Restic **directly**, without a local staging copy. Bound the save suspension; attempt `save-on` on success, failure, cancellation and timeout. Make failed re-enablement visible and recover safely after interruption. This may pause saves for the duration of remote transfer and does not guarantee consistency for independently writing mods.
- Browse and download snapshot contents. Restore in place only with the server stopped, explicit confirmation and a successful safety snapshot of affected content. Preserve unrelated files. Restore as a new server using an existing configuration or selected template, with fresh identity and ports. Never modify the source server during a clone. No automatic backup-linked replicas.

## 8. Networking

```text
Players :25565 ─┐                                  ┌─ Java handshake → local server
HTTPS   :443 ───┴─ VPS TCP relay ⇄ reverse tunnel ─┼─ home TLS → HTTP service
                     initiated from home           └─ home TLS → admin (opt-in only)
```

The VPS is a transport endpoint, not an administrative peer. Use a maintained embeddable reverse-tunnel library, not a new protocol. Authenticate and encrypt the tunnel. Reconnect from home. The proxy needs bootstrap configuration, not server inventory, admin credentials, TLS private keys or a database. It may forward streams only to predefined runtime handlers. **Never accept a proxy-supplied dial address, port or privileged control command.** A hostile relay can drop or inject public traffic, not use the runtime as a LAN proxy. Treat all incoming bytes as untrusted.

- Configure one base domain, e.g. `mc.jdeiss.com`, with DNS-only `*.mc.jdeiss.com` pointing at the VPS. Inspect the Java handshake at home for status and login; route by normalized hostname, not by public port per server. Reject unknown or malformed routes. Log client IPs on the VPS; no transparent player IP forwarding to Minecraft.
- Servers may publish zero or more **public** HTTP routes to explicitly configured loopback services. Validate targets against reserved management listeners. Require unique labels within each protocol. Minecraft and HTTP may reuse a label. Reserve the admin HTTP hostname even when disabled. Reject inconsistent TLS/HTTP routing and unknown hosts rather than falling back to admin.
- Terminate public HTTPS at home. Load supplied certificate and key paths, support wildcard certificates and reload renewals. Public admin opt-in covers both SPA and API, including WebSockets. Disabling it must leave public game and HTTP routes working. Private HTTP permission does not imply public plaintext forwarding.
- A compromised VPS can interrupt service or attempt impersonation, including via domain validation. Home TLS termination alone does not prevent fraudulent certificate issuance. Document residual risk and keep private administration the default.

## 9. Clients, observability and jobs

**CLI:** resource-first commands such as `ownhost servers create survival --template fabric`, `ownhost backups create survival --detach --json`, `ownhost jobs wait <id>`, `ownhost config apply -f -`. Prompt only on interactive terminals. Every action has a non-interactive path; `--yes` confirms destructive actions. Use stable documented exit codes, results on stdout, diagnostics on stderr, structured errors in JSON mode and JSON Lines for streams. No prompts, ANSI or spinners in `--json` mode.

**Web:** selected prototype **05 — Telemetry**. Horizontal navigation; CPU, memory and disk history above a dense server table with activity alongside and backup jobs below. Show host uptime, proxy health, server states, measured resource usage, allocated heap, player counts, upcoming backups and failures. Allow direct start/stop/restart and console access. Dark, technical, desktop-first; keep mobile navigation and actions usable. Collapse into a sensible single-column layout at narrow widths. No prototype switcher or simulated metrics in production. Show unavailable data honestly.

**Jobs and events:** long actions such as startup, transfers requiring background work, backups and restores expose persistent job IDs, progress, results, failure details and safe cancellation where supported. CLI waits by default; `--detach` returns immediately. Support list/get/wait/cancel. Client disconnect does not cancel work. Reconcile interrupted jobs after a runtime restart. Record severity-tagged events, including crashes, exhausted retries, backup/pruning failures and proxy disconnects. Stream changes to all authorized viewers; reconnect by refreshing current state. No external notifications.

## 10. Verification policy

Verify observable behavior through the executable, API, browser and public network boundaries. Use isolated data roots, deterministic clocks and explicit readiness signals, not sleeps. Use fixture processes and local services for failure paths; verify direct Java and custom launches, Restic restores and a real Minecraft client/server before release. Do not require live production credentials or modify a real world during automated tests.

## 11. Decisions requiring evidence

These are implementation gates, not approved dependencies or extra features. Record the chosen solution and limitations in the milestone that resolves each.

1. **Tunnel:** demonstrate a maintained Bun-compatible embedded transport with the required direction, reconnection and destination restrictions. If none qualifies, return for a decision rather than silently adding a daemon or custom protocol.
2. **Supervision:** prove safe cleanup after abrupt exit, readiness for status-disabled servers, and a reliable shutdown path on each target platform. Define timeout and healthy-reset defaults.
3. **Terminal:** confirm Fleet package licensing, upstream packaging and scrollback behavior. Pin reusable Git dependencies to upstream GitHub revisions, never local checkout paths.
4. **Data consistency:** verify JSON edit behavior on running Minecraft, save confirmation and timeout behavior across supported launchers, and exact world/config discovery. Document where a restart or explicit include is necessary.
