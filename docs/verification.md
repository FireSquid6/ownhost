# Initial release verification

**Implementation:** M01–M19 have code or operational documentation. **Release status:** local integration tested; real Minecraft acceptance, independent-network deployment and platform checks remain open. This page records what the tests actually establish, not a claim that every acceptance item is complete.

**Last local run (x86-64 Linux):** `bun run check` passed; `bun test packages` passed 110 tests in 17 files with 848 assertions and no failures. The offline Nix build and `tests/release.ts` against its installed executable passed, including proxy authentication, direct custom process startup, live Restic backup, clone launch, public TLS sign-in and transfers, responsive browser provisioning, admin stream revocation, autostart and persisted private policy after restart.

## Reproduce

Run from a clean source tree on x86-64 Linux with Bun, Node 24, Perl, Restic, rclone, OpenSSH, OpenSSL and Chromium. Alternatively use the optional Nix development shell to supply the CLI tools. The tests create disposable data roots and use ephemeral loopback ports. They do not need a personal installation, public DNS, Mojang account, Minecraft JAR or cloud credentials. Leave the caller's `HOME` and `OWNHOST_DATA_DIR` pointed away from production when doing manual checks.

```sh
export CHROME="$(command -v chromium)"
# Optional: nix develop path:.
bun install --frozen-lockfile --ignore-scripts --linker hoisted
bun run check
bun test packages
bun run build
bun packages/web/fixture.browser.ts
bun tests/release.ts dist/ownhost
# Optional package verification:
# pkg=$(nix build path:. --no-link --print-out-paths)
# bun tests/release.ts "$pkg/bin/ownhost"
```

The last check uses the installed command in a disposable working directory. The host must resolve `admin.localhost` to loopback. It generates short-lived TLS and SSH credentials, uses a synthetic pre-initialized root and configures a custom Bun fixture command **before** starting any game process. Chromium ignores the fixture's self-signed certificate; the CLI explicitly trusts the temporary CA. No public certificate validation is implied. Set `OWNHOST_SHOTS` to a private output directory to retain responsive screenshots. The browser and child processes close on completion. The [web fixture](../packages/web/README.md) also supports isolated headful runs with adm.

### Java and software

`bun tests/java-release.ts dist/ownhost` is an opt-in network test. It requires an existing JDK with `javac --release 16` and `jar` on the **test driver's** PATH. The driver compiles a synthetic TCP server and runs the standalone Ownhost runtime with **only Perl** on its PATH. It verifies the first start for Minecraft version `1.17.1` downloads and launches Temurin 16, checks substitutions, stops, clears the download cache, and restarts from the installed JDK without downloading it again. The fixture contains no Minecraft code. The Linux x64 Temurin 16 and 25 archives were also extracted and checked with `java -version` in disposable roots.

`packages/runtime/{download,java,software,modrinth,runtime}.test.ts` cover provider selection using fixtures, hash failures, shared downloads, cancellation, installations and manual Java updates, pack extraction, publish recovery, nested working directories and launch inheritance. CLI and browser fixtures cover installation, Java management and progress. Live provider metadata checks do not verify execution of any third-party game or mod installer.

## Evidence by milestone

For a focused run, pass the listed test files to `bun test` from the development shell. `release` means the last command above. `browser` means the separate browser fixture. The full package suite includes these focused tests.

| Milestone | Check | Observed behavior |
| --- | --- | --- |
| M01 | `packages/runtime/runtime.test.ts`, `packages/cli/cli.test.ts`, release | Refused absent consent and repeat initialization, private custom root/socket, exclusive runtime, typed host read and embedded SPA. |
| M02 | `packages/proxy/transport.test.ts`, `packages/proxy/routes.test.ts` | Embedded `ssh2` in separate processes, simultaneous streams, failed authentication, reconnection and hostile relay sentinel. [Transport details](../packages/proxy/README.md). |
| M03 | `packages/runtime/auth-store.test.ts`, `packages/runtime/runtime.test.ts`, browser | Invite race, fake-clock expiry, password/session revocation, login throttling, CSRF, origin denial, cookie and local recovery. Checked filesystem modes; no second OS account used. |
| M04 | `packages/cli/cli.test.ts`, `packages/runtime/runtime.test.ts`, browser, release | Named profiles, token automation, stdin YAML, invalid apply preserving bytes, manual edit on restart and structured errors. |
| M05 | `packages/runtime/jobs.test.ts`, `packages/cli/cli.test.ts`, release | Persistent job state, interrupted row reconciliation, serialized queue, wait/detach/cancel, JSON Lines and stream revocation. |
| M06 | `packages/runtime/runtime.test.ts`, release | Independent template copies, route and port validation, allocation exhaustion, second-root discovery, confirmed deletion and isolated clones. |
| M07 | `packages/runtime/process-lifecycle.test.ts`, release | Direct custom, JAR and argument-file launches, managed properties, readiness, controlled retries/timeouts, shutdown, SIGKILL, process lease and autostart. [Platform limits](../packages/runtime/process-supervision.md). |
| M08 | `packages/web/model.test.ts`, browser, release | Six-instance Telemetry layout, fake-clock chart history, independent updates, operational controls and no page-width overflow at 320/390px and desktop widths. |
| M09 | `packages/web/terminal-server.test.ts`, `packages/web/terminal-replay.test.ts`, CLI/process tests, release | Unicode, ANSI styles, bounded replay, stdin and live console events over forwarded TLS. [Fleet provenance and licensing](terminal.md). |
| M10 | `packages/runtime/files-fixtures.test.ts`, CLI tests, browser, release | Binary and directory round trips, 32 MiB streamed hash, interruption, stale writes, unsafe links/archives, YAML protection, live edits and relayed transfers. No over-RAM stress result. |
| M11 | File and process tests, browser | Property formatting and unknown keys, managed network values, all four JSON lists, concurrent write rejection. Verify actual game reload behavior separately. |
| M12 | `packages/runtime/backup-fixtures.test.ts` | Real Restic against local and disposable authenticated `rclone serve s3` repositories, custom world detection, partial failures, browsing and download. |
| M13 | Backup tests, release | Flush confirmation, cancellation/timeout/disconnect, save recovery marker, direct live backup and restored fixture bytes. |
| M14 | Backup and job tests | Simulated UTC cron catch-up, overrides, manual priority, retention survivors, pinning and shared-repository isolation. |
| M15 | Runtime and backup tests, release | Safety snapshot failure, rename recovery, successful restore, unchanged source, independent configuration, fixture clone launch. [Space and rollback requirements](recovery.md). |
| M16 | Proxy tests, release | Actual relay and runtime binaries, local reverse connection, status/login framing, invalid packets, routing changes and relay restart. Not a physical two-network test. |
| M17 | Proxy tests | SNI/Host checks for service HTTP, TLS renewal, reserved routes, private-by-default administration and rejection of relay-selected targets. |
| M18 | Proxy tests, release | Browser sign-in, CLI profile and API key, live WebSocket, transfers, immediate stream revocation, private socket and persisted default-off policy after restart. |
| M19 | [Nix verification](../nix/README.md), release | Locked x86-64 Linux package, offline build, compiled CLI/runtime/proxy, browser provisioning and end-to-end recovery with a non-Minecraft fixture. |

## Remaining human release gates

1. **Real Minecraft and mods.** The operator must read and accept the EULA, supply compatible vanilla and modded distributions and use a disposable root. Follow [first server](../README.md#first-server). Join with a real Java client. Check player counts, chat/console input, managed ports, heap and shutdown. Change a property and a whitelist entry using a known UUID, compare disk state before and after restart, and confirm enforcement in game. Repeat for the chosen mod loader.
2. **Real recovery.** Change a recognizable block in the disposable world. Verify the backup preview includes all dimension and mod data, create a live backup, check `save-on`, stop the source and restore as a new server. Join the clone and compare the block, inventories and mod data. Test a slow/failed upload, verify saving resumes and retain the original until recovery is confirmed.
3. **Deployment.** Use a separate VPS and home machine with home ingress blocked, trusted DNS and a publicly valid certificate. Verify both game hosts and HTTP routes from a third network, private-only admin by default, encrypted opt-in, disabling access and reconnecting after a VPS restart. Verify against the intended S3 provider before enabling pruning. Do not expose admin simply to test if private-only operation is required.
4. **Before a stable release.** Exercise full server supervision and recovery on each native target; CI building and smoke-testing a platform does not establish real-world Minecraft compatibility. Run a restore/upgrade rehearsal on copied data, including an actual previous release when available. Test sustained transfers larger than available RAM and validate mobile interactions on hardware if those are deployment requirements.
