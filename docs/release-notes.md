**Alpha software.** Test with a disposable installation before relying on Ownhost. Back up any existing data root before upgrading. A working launcher and backup fixture is not a guarantee that a particular modpack will start or restore correctly.

Ownhost includes a web dashboard and CLI, managed Temurin Java, Minecraft server and Modrinth pack installation, console and file management, Restic backups and an optional reverse relay. No system Java or Nix installation is required.

### New in 0.3.0

- The dashboard puts servers and actionable failures first. Server pages show a copyable local or public join address, the console can jump back to live output, and Events filters can be shared by URL.
- Backup pages distinguish the latest successful snapshot from the next scheduled run. Restore reviews show the source and destination and default to a test clone.
- Publish Minecraft from the server’s **Networking** tab without restarting it. Join addresses include the configured public Minecraft port when it isn’t the default.
- S3 backup destinations can use a prefix within a bucket. Changing a prefix selects a different repository; it does not move existing snapshots.
- The [first-server guide](https://firesquid6.github.io/ownhost/first-server/) now walks through a local join with separate Dashboard and CLI instructions. The [VPS proxy guide](https://firesquid6.github.io/ownhost/proxy/) covers public play separately.

### Install or update

Linux x86-64, Linux ARM64 and Apple Silicon macOS:

```sh
curl -fsSL https://firesquid6.github.io/ownhost/install.sh | sh
```

This installs the newest published version **including prereleases**, not necessarily the version on this page. The installer checks SHA-256 and prompts before using your package manager for missing dependencies. It does not start servers or accept the Minecraft EULA.

For this exact version, download the matching `ownhost-*` executable and check it against `SHA256SUMS` before making it executable. macOS binaries are ad-hoc signed, not notarized. Windows is not supported yet.

[Documentation](https://firesquid6.github.io/ownhost/) · [Report an issue](https://github.com/FireSquid6/ownhost/issues)
