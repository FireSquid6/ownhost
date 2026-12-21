# Ownhost implementation milestones

Source of truth: [SPEC.md](SPEC.md). See the [verification matrix](docs/verification.md) for test commands, evidence by milestone and remaining human release gates. Numbers identify milestones; only the **Requires** lines impose order. Checks below are acceptance criteria, not a substitute for the test report. Unchecked items include partially verified work.

## Definition of done

- Implement each user-facing capability through the runtime, typed API, CLI **and** web UI in the same milestone unless explicitly scoped as a technical check. Include configuration parity, validation, errors, authorization and live updates for that capability.
- Give each milestone a repeatable verification recipe in the repo, including fixture setup, exact command, expected observations and cleanup. Add automated regression coverage for nontrivial behavior. A milestone is complete only after its checks pass and evidence is recorded. The checks below describe the required evidence, not commands assumed to exist today.
- Run from a fresh temporary root with only the listed dependencies. Never require a later milestone, personal credentials, an existing world or public DNS for routine tests. Use fake clocks for expiry, retry and scheduling; wait on observable events, not sleeps. Keep real-provider and real-game smoke tests separate.

## M01 — Boot one local installation

**Requires:** none. **Spec:** §§2–4. Bootstrap exception: local CLI and loopback-only web shell, no network admin access yet.

- [x] From a clean checkout enter the pinned Nix shell, install locked workspace dependencies, build and run `ownhost --help`. Confirm the single entry point, Elysia/Eden type check, embedded React shell and absence of a systemd requirement.
- [ ] Run `ownhost init` against a temporary custom root. Verify first-admin hash, explicit EULA choice, YAML, migrations and owner-only socket. Repeat initialization and verify existing data survives. Verify the default root with a temporary home.
- [x] Start the runtime; read host identity through the socket and render the same value through the typed client in a local fixture. Deny unauthenticated network access to admin data. Restart and verify persistence through the typed store.

## M02 — Prove the reverse transport boundary

**Requires:** M01. **Spec:** §§8, 11. Technical check; not the public routing feature.

- [x] Demonstrate a candidate library with two isolated local processes and a fixed echo handler. Only the home side initiates the tunnel. Verify bidirectional bytes, concurrent streams, disconnect and reconnection after restarting the relay.
- [x] Reject invalid peer credentials. Use a separate sentinel listener to prove a malicious relay cannot select a destination, reach the local socket or activate an unregistered handler.
- [x] Record upstream revision, license, Bun compatibility, security model and test results. If no library meets the requirements, mark this milestone blocked and present the tradeoff before proceeding with M16.

## M03 — Sign in and invite a second administrator

**Requires:** M01. **Spec:** §4.

- [x] Log in through the browser and CLI. Create a join code, register a second account and verify equal access. Race two registrations with one code: exactly one succeeds. Exercise expiry, invalid codes, duplicate email, rate limits and wrong passwords.
- [x] Verify browser cookie flags, CSRF and WebSocket origin rejection. Advance 30 inactive days: browser session expires, CLI session survives. Revoke a session, then change a password and confirm all affected sessions lose access.
- [ ] Reset a password through the local socket after losing network credentials. Verify another OS user cannot use it. Test explicit private HTTP and HTTPS listeners without a proxy.

## M04 — Automate administration and configuration

**Requires:** M03. **Spec:** §§3–4, 9.

- [ ] Create a named API key; use it via environment variables, revoke it and prove it fails. Check logs, exports and database for plaintext credentials. Exercise two profiles on separate fixture runtimes and verify default selection and owner-only credential permissions.
- [ ] Read, update, export and apply a global setting via CLI stdin and UI. Restart after a manual YAML edit and confirm both clients agree. Apply invalid input and compare original bytes. Repeat this round-trip for every new configuration resource as it lands.
- [x] Capture stdout, stderr and exit status for success, validation failure, denied access and missing confirmation without a TTY. Parse `--json` output and verify no prompts or styling. Document exit codes and credential resolution.

## M05 — Observe a running or interrupted job

**Requires:** M04. **Spec:** §9.

- [x] Use a controllable fixture job to exercise default wait, `--detach`, list/get/wait/cancel, progress and structured failure. Disconnect a client, finish the job, then reconnect to its terminal result.
- [ ] With two authenticated viewers verify ordered status changes, JSON Lines, severity-tagged event history and a fresh state read after reconnect. Revoke access during streaming.
- [x] Restart mid-job. Verify persisted history and a truthful interrupted state, not a permanently running job. Verify unsupported cancellation returns a clear error.

## M06 — Create portable servers from templates

**Requires:** M04. **Spec:** §§3, 5.

- [ ] Create and edit a template with a fixture launch configuration, mod and configuration. Create two servers. Compare independent files, fresh IDs, generated EULA and distinct persistent ports. Change/delete the template; both copies stay unchanged.
- [ ] Exercise list, inspect, edit, export/apply and confirmed deletion for each resource. Test duplicate IDs, invalid paths, occupied ports, range exhaustion and a manual override. A failed create leaves no half-registered server.
- [x] Copy a stopped server directory into a fresh installation and verify discovery without the original database. Confirm a conflicting port is reported rather than silently reused.

## M07 — Start, supervise and stop a server

**Requires:** M05, M06. **Spec:** §§5, 11.

- [x] Launch a direct custom fixture app without Nix that reports its working directory and environment, implements a controlled status responder, and spawns a child. Verify port, bind address, heap contract, data-relative working directory, and `starting` until ready. Demonstrate the status-disabled alternative.
- [x] Drive startup timeout, clean exit, crash, manual stop, restart and shutdown. Exercise all restart policies, configured delays, healthy reset, retry exhaustion and autostart with a fake clock. Confirm events and job results agree with observed processes.
- [x] Force runtime termination and restart. Verify no duplicate or abandoned server tree, no unrelated process terminated and no port conflict hidden. Record the platform-specific supervision decision and tested limits.

## M08 — Deliver the Telemetry dashboard

**Requires:** M07. **Spec:** §9.

- [x] Populate six fixture servers in mixed states. Verify the selected #05 composition: horizontal navigation, three host history charts, server table, adjacent activity and job area below. Show real readings or explicit unavailable states, not prototype traces.
- [ ] Compare known samples against CLI/API values: uptime, CPU, disk, memory, measured server usage versus heap, players and totals. Show proxy unconfigured and no scheduled backups until those features exist.
- [ ] Start/stop/restart from the table and from a second client. Verify live convergence without reload. Review desktop and 320/390px screenshots for usable navigation, labeled values, accessible controls and no page-width overflow. Add the console shortcut with M09.

## M09 — Operate the same console from multiple clients

**Requires:** M08. **Spec:** §§6, 11.

- [ ] Document the Fleet terminal reuse decision and pinned upstream source. Open two browsers and CLI `logs --follow`; emit colored, Unicode and high-volume output. Verify bounded replay, legible rendering, independent viewer sizes and no process interruption on disconnect.
- [x] Send commands using web, interactive CLI and `exec`. Verify exact stdin delivery without RCON, no invented response, and rejection when stopped. Switch servers with an unsent draft and prove it cannot reach another server.
- [x] Verify the dashboard shortcut, reconnect, auth rejection and JSON Lines output. Confirm terminal input cannot start a separate host shell.

## M10 — Manage files safely

**Requires:** M06. **Spec:** §6.

- [ ] Round-trip a nested directory and binary file through CLI and browser for both server and template roots. Exercise browse, create, CodeMirror edit, rename, move, copy, archive, extract and delete. Compare hashes.
- [ ] Stream a file larger than the test process memory budget; interrupt replacement and verify original bytes and temporary-file cleanup. Reject absolute/traversal paths, symlink escapes and malicious archive entries; verify an external sentinel is unchanged.
- [x] Verify file operations do not gate on running state using a runtime-state fixture. Check invalid managed YAML cannot bypass validation through file upload or extraction.

## M11 — Edit properties and player lists

**Requires:** M07, M10. **Spec:** §§5–6, 11.

- [ ] Edit a typed property, unknown key, raw comment and whitelist enforcement. Restart and verify persisted values plus managed bind/port enforcement. Check invalid input and restart indicators.
- [x] Exercise add, edit and removal across whitelist, operators, player bans and IP bans. Compare the four files with expected Minecraft formats, including online and offline identity fixtures. No RCON or command-based CRUD.
- [ ] Simulate a concurrent Minecraft write and verify conflict handling. Demonstrate what is saved versus loaded while running and validate persistence after shutdown/restart. Repeat on a real server in M19.

## M12 — Take and inspect a stopped-server backup

**Requires:** M07. **Spec:** §7.

- [x] Configure a local encrypted Restic repository and a disposable S3-compatible endpoint. Back up a stopped server to both through one manual job. Verify it never launches, secrets stay redacted, and each destination has a readable snapshot.
- [x] Compare snapshot manifests against a fixture with a custom world name, multiple dimensions, mods, configs, logs and runtime files. Check default scope, explicit includes/excludes and preview. Browse and download selected content; compare hashes.
- [x] Fail one destination and verify partial failure is visible. Demonstrate serialized work across two servers and no cross-server snapshot confusion in a shared repository.

## M13 — Back up a live world without leaving saves disabled

**Requires:** M09, M12. **Spec:** §§7, 11.

- [x] Gate a fixture server's flush response. Verify `save-off` then `save-all flush`, no Restic read before confirmation, no staging copy and `save-on` after the direct backup.
- [x] Inject missing confirmation, timeout, transfer failure, cancellation, disconnect and interrupted runtime. Verify bounded suspension, attempted re-enablement on every applicable path and an explicit failure/recovery event if re-enablement cannot be confirmed.
- [x] Restore into an isolated test directory with Restic and compare fixture world bytes. Record the selected timeout and limitations for modded servers.

## M14 — Schedule and prune backups

**Requires:** M13. **Spec:** §§7, 9.

- [x] Advance a fake clock across cron triggers, overrides and several missed intervals. Verify one catch-up per affected server, no duplicate pending work and no startup of a stopped server. Verify next-run times on the dashboard.
- [ ] Queue manual, scheduled and prune work together. Observe one active operation, manual priority over waiting scheduled jobs, and no repository overlap. Confirm failed pruning appears in event history.
- [x] Seed dated snapshots from two servers in one repository. Run last/daily/weekly/monthly retention and verify exact surviving IDs, including pins and the untouched second server. Verify unpinning restores ordinary retention.

## M15 — Recover or clone a server

**Requires:** M12. **Spec:** §7.

- [ ] Reject live or unconfirmed in-place restoration. Force a safety snapshot failure and verify the target remains untouched. On success compare restored hashes, unrelated files and the pre-restore safety snapshot.
- [ ] Restore as new from a template and from existing configuration. Check independent identity, ports and routing, launch the clone, and verify source hashes are unchanged. Handle missing runtime definitions explicitly.
- [x] Exercise failed or cancelled restoration. Report recoverable state and do not advertise an incomplete server as ready. Verify snapshot download remains non-mutating.

## M16 — Publish Minecraft through the VPS

**Requires:** M02, M07. **Spec:** §8.

- [ ] Run `ownhost proxy` and `ownhost runtime` in isolated networks with inbound connections to the home network blocked. Route two Java hostnames over one public port, including status and login, using fragmented handshake fixtures.
- [ ] Add/change a route from either admin client without touching the VPS. Exercise normalization, duplicate labels, malformed packets, unknown hosts and offline servers. Confirm no default route to admin or arbitrary destination.
- [ ] Restart the proxy. Observe disconnect events, dashboard status, reconnection and restored connectivity. Verify the VPS holds no inventory or admin secrets and logs original peer addresses. Stop the proxy and verify local administration still works.

## M17 — Publish HTTP services without publishing administration

**Requires:** M16. **Spec:** §§4, 8.

- [x] Configure two HTTP services and a test wildcard certificate at home. Verify HTTPS reaches the correct loopback service and the same label works for Minecraft. Reload a renewed certificate and inspect the new fingerprint.
- [x] Reject duplicate HTTP labels, reserved admin names, conflicting SNI/Host, non-loopback and management destinations. Probe the admin hostname, API and WebSocket through the relay with default settings: none are reachable.
- [x] Confirm the relay has no TLS private key and cannot enable forwarding to admin by changing its own configuration. Test a hostile relay against a private sentinel service.

## M18 — Explicitly opt into remote administration

**Requires:** M17, M09, M10. **Spec:** §§4, 8–9.

- [x] Enable public admin forwarding at home. Use browser login, profile login, API key, live console and file transfer through the public HTTPS endpoint. Confirm unauthorized requests and cross-origin mutations still fail.
- [x] Disable exposure and verify existing forwarded admin streams close and new requests fail, while private access, games and public HTTP services continue. Restart both processes and retest persisted exposure state.
- [x] Document DNS, certificate renewal, tunnel bootstrap, private-only deployment, compromised-relay limitations and credential recovery. Verify setup using a fresh fixture, not a developer checkout's secrets.

## M19 — Verify the distributable end to end

**Requires:** M11, M14, M15, M18. **Spec:** all sections.

- [x] Build the locked Nix package from a clean checkout. On a clean target outside the source tree run the single executable in CLI, runtime and proxy modes with no separate web server, systemd dependency or local Git-path input. Record the platform matrix and external requirements.
- [ ] With explicit EULA consent, use a disposable real Java server and modded template. Join by hostname with a real client, send a console command, edit properties/player files, verify after restart, take a live snapshot and launch a restored clone. Record actual compatibility limits.
- [ ] Compare the YAML field inventory against both clients. Exercise non-interactive provisioning and a browser-only workflow, desktop and narrow-screen layouts, auth recovery, upgrade/migrations, shutdown and cleanup. Confirm no prototype data, real secrets or personal worlds ship.
- [x] Publish reproducible setup, test, backup recovery and rollback instructions. List any gaps honestly; deferred features are not release requirements.
