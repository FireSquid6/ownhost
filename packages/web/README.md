# Ownhost web UI

Run from the repository root:

```sh
bun install --linker hoisted --frozen-lockfile
bun run --cwd packages/web build
bun test packages/web/model.test.ts
CHROME="$(command -v chromium)" bun packages/web/fixture.browser.ts
```

The build emits only `packages/web/dist/index.html`. The runtime embeds it and serves it at the same origin as the API. The SPA uses hash URLs for deep links and cookie sessions; it does not store a browser credential in JavaScript storage. Chromium is a test tool, not a runtime dependency.

`fixture.browser.ts` serves the actual built HTML from an ephemeral loopback port with an in-memory test API. No installation, EULA acceptance, Minecraft process, world, or backup repository is required. It shuts down Chromium and the fixture listener on completion. Set `OWNHOST_SCREENSHOTS=/absolute/directory` for full-page 1280/390/320px screenshots. Set `OWNHOST_HEADFUL=1` and run inside a fresh `adm` workspace for isolated Wayland testing. This fixture verifies:

- M03/M04: rejection of invalid credentials, cookie sign-in/out, invitation registration, a configuration edit and a one-time API key display/revocation.
- Proxy: installer command and clipboard, failed pairing and retry, live connection and version alerts, replacement cancellation, and disabling without losing the pairing details.
- Hosted networking: approving a link code, publishing and unpublishing a Java address, and unlinking without changing the saved BYO configuration.
- Server networking: route links, enabling and disabling while running, hostname validation, preserving unrelated configuration, and copying saved addresses with default and custom public ports.
- M05/M07/M08: telemetry updates with synthetic fixture values and an advanced browser clock, six server rows, lifecycle controls, a separate WebSocket update, activity, backup jobs and narrow-screen containment.
- M09/M10/M12: console replay and stdin acknowledgment, authenticated native browser download and upload, CodeMirror file edit, and snapshot browsing.
- Java and software: startup and installation progress, server/template provisioning, launch settings, Modrinth discovery and binary upload, managed Java and cache operations at narrow widths.

New servers can start empty or copy a template. On a server or template, use **Software** to install into an empty data directory and **Launch** to configure a JAR, Java args file, or custom executable. The Java selector edits only Java keys in the current launch YAML draft; apply the draft to save. For Modrinth you can browse popular packs, search, paste a project URL, or upload a `.mrpack`; uploaded archives remain in the root of **Files**. Manage Java from the server console or **Config → Java and cache**. Open a server from **Overview**, then choose **Backups** to manage its snapshots.

Telemetry retains up to one hour of observed samples in the current tab, starting empty at sign-in. Missing data and gaps are shown as such. Browser file downloads are same-origin attachment requests and are handled by the browser’s download manager; uploads pass a `File` directly to the shared client. The in-browser text editor is limited to UTF-8 files up to 2 MiB; use transfers for larger or binary files. The editor checks the latest data before saving, but runtime validation and atomic writes are authoritative. The fixture does not prove Restic behavior, native mobile behavior, live Minecraft file consistency, public forwarding, or cluster-wide/browser-reload telemetry history.
