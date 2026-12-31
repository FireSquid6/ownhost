# Ownhost

Manage Minecraft Java servers on your own machine. Ownhost downloads Java and server software on demand. No Nix installation or system JVM is required. The same `ownhost` command runs the home runtime, the optional VPS relay and the admin CLI. The runtime serves the web app. No systemd, separate web server, external database or inbound internet port at home is required.

**Trust model:** every administrator can run code as the runtime user by setting launch commands or installing software and mods. Use a dedicated unprivileged OS account. Don't give accounts or API keys to people you wouldn't trust with that account's shell. The relay is not an administrator.

## Install or update

[Documentation](https://ownhost.dev/docs/) · [Legacy docs](https://firesquid6.github.io/ownhost/) · [Releases](https://github.com/FireSquid6/ownhost/releases) · [MIT license](LICENSE)

**Alpha:** use a disposable world for your first test. Linux x86-64 and ARM64 (glibc) and Apple Silicon macOS are supported release targets. Windows is not yet supported.

```sh
curl -fsSL https://firesquid6.github.io/ownhost/install.sh | sh
```

The [installer](scripts/install.sh) selects the newest published version, **including prereleases**, verifies its SHA-256 and installs it under `~/.local/bin`. It checks for Perl and Restic and asks before installing missing packages. Add `~/.local/bin` to `PATH` if needed. Stop the runtime and back up your data before updating; restart it to use the new version. See [installer details](docs/installer.md).

## Start privately

```sh
ownhost --version
ownhost init
ownhost runtime
```

`init` prompts for the first administrator and explicit acceptance of the [Minecraft EULA](https://aka.ms/MinecraftEULA). Use an empty directory. The default is `~/ownhost`; set `OWNHOST_DATA_DIR` or pass `--data-dir PATH` consistently to change it. `runtime` stays in the foreground. SIGINT or SIGTERM requests a graceful shutdown of all managed servers.

Open **http://127.0.0.1:8787** and sign in. For a private connection from another computer, use `ssh -N -L 8787:127.0.0.1:8787 USER@HOME_HOST` and open the same URL there. Alternatively, set `admin.host` to a LAN/Tailscale address and restart the runtime. HTTP sends credentials in plaintext; prefer TLS or a trusted encrypted tunnel. Publishing a game **does not publish administration**.

The local CLI uses an owner-only Unix socket. `ownhost --local users list` and `ownhost --local users reset ID` provide account recovery. Create a 15-minute join code with `ownhost users invite`. Registration has no email delivery. The [CLI reference](packages/cli/README.md) covers profiles, JSON, API tokens, streams, confirmations and exit codes.

## First server

In another shell with `ownhost` on `PATH`, while the runtime is running:

```sh
ownhost servers create survival --memory-mb 4096 --hostname survival
ownhost software install survival vanilla --minecraft 1.21.1
ownhost servers start survival
ownhost console survival
```

Or create an empty server or template in the web app. Use **Software** for Vanilla, Paper, Fabric, Forge, NeoForge or a Modrinth pack (search, project URL or `.mrpack` upload). Installers only populate empty `data/` directories; they don't upgrade existing servers. To supply your own JAR, upload it as `data/server.jar` instead. Choose **Launch** to change the Minecraft version, Java version, external JVM path, arguments or custom executable. Templates are copied, not linked.

**Java** defaults to automatic selection, falling back to Java 25. Missing Temurin JDKs download on first use; updates require an explicit request. Manage them from the server console. See [software, Java and custom commands](docs/software.md) and [process supervision](packages/runtime/process-supervision.md). Existing flake launchers are not migrated; reconfigure them before starting.

The runtime assigns a loopback port and enforces it and `server-ip` before launch. `ownhost servers get survival` shows the port. Without a relay, a local client can join `127.0.0.1:PORT`. For public players, open **Config → Proxy** and follow the [VPS proxy setup guide](https://firesquid6.github.io/ownhost/proxy/). The Debian/Ubuntu installer creates a systemd service on the VPS only. Pair it using its trusted output, point a DNS-only wildcard at the relay and publish game or HTTPS routes. Optional [automatic TLS](cloud/docs/src/content/docs/networking.md#automatic-wildcard-tls-at-home) uses lego v5 on the home machine. Public admin access requires a separate opt-in and home TLS.

For managed Minecraft Java publishing, see the [hosted relay guide](cloud/docs/src/content/docs/managed-relay.md). The hosted service is separate from the open-source home runtime. Bring-your-own VPS remains accountless. Deployment instructions are in [`cloud/README.md`](cloud/README.md) and [`infra/README.md`](infra/README.md).

## Configuration and data

- `config.yaml`, `servers/ID/ownhost.yaml` and `templates/ID/template.yaml` are authoritative. Use **Config** or the resource's **Configuration** tab, or `ownhost config export` / `ownhost config apply -f FILE` and the equivalent server/template commands. The runtime validates and atomically replaces managed YAML. Restart after out-of-band edits; launch settings take effect on the next start. Apply listener changes with the proxy disabled, restart, then re-enable it.
- `ownhost.sqlite` contains accounts, credential hashes, events, job history and schedule cursors. Do not edit it directly. Keep the data directory `0700`. For an installation migration, stop the runtime first and copy the **entire** directory including `.ownhost-backups/namespace`. Retain the same server IDs for access to existing repository snapshots.
- The file editor allows writes while Minecraft runs. Minecraft can overwrite live changes; stop the server before replacing worlds. Player management writes Minecraft JSON directly. Use the correct online or offline UUID; a saved change is not proof the running JVM has loaded it. Restart when needed. Keep secrets outside served directories and reference them by filename.
- The Telemetry dashboard collects up to an hour of samples while the tab is open. Host memory, process-tree measurements and configured Java heap are different quantities.

## Operations and development

To build from source, use Bun and Node.js 24, with Perl (including its core modules) for process supervision and Restic for backups. The compiled executable embeds the UI and Bun runtime.

```sh
bun install --frozen-lockfile --linker hoisted --ignore-scripts
bun run check
bun run build
./dist/ownhost --version
```

- [Release and docs deployment](docs/publishing.md)

- [Backup configuration, restoration and rollback](docs/recovery.md)
- [Build, dev shell and dependency pins](nix/README.md) · [Web UI](packages/web/README.md) · [Fleet terminal provenance](docs/terminal.md)
- [Verification matrix and remaining release checks](docs/verification.md)
- [Specification](SPEC.md) · [Milestones](MILESTONES.md) · [Deferred work](DEFERRED.md)

Validated with fixture launchers, not a real Minecraft world. Review the verification matrix before entrusting irreplaceable data to this build.
