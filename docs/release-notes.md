**Alpha software.** Test with a disposable installation before relying on Ownhost. Back up any existing data root before upgrading. A working launcher and backup fixture is not a guarantee that a particular modpack will start or restore correctly.

Ownhost includes a web dashboard and CLI, managed Temurin Java, Minecraft server and Modrinth pack installation, console and file management, Restic backups and an optional reverse relay. No system Java or Nix installation is required.

### New in 0.4.0

- Link to the managed relay at [ownhost.dev](https://ownhost.dev) from **Config → Proxy** to give a Minecraft Java server a public address without a VPS or open home ports. Free accounts publish one server at a random `free.ownhost.dev` address. The Paid plan is coming soon.
- Publish and unpublish through the managed relay from the server's **Networking** tab. The dashboard shows the public join address once the relay is connected.
- The managed relay and your own VPS proxy can't be used at the same time. Existing VPS proxies keep working without an account; disable yours before linking.
- Unpublish a server's managed addresses before deleting it.

See the [managed relay guide](https://ownhost.dev/docs/managed-relay/). The managed relay carries Minecraft Java only, not the dashboard, HTTPS services or Bedrock.

### Install or update

Linux x86-64, Linux ARM64 and Apple Silicon macOS:

```sh
curl -fsSL https://firesquid6.github.io/ownhost/install.sh | sh
```

This installs the newest published version **including prereleases**, not necessarily the version on this page. The installer checks SHA-256 and prompts before using your package manager for missing dependencies. It does not start servers or accept the Minecraft EULA.

For this exact version, download the matching `ownhost-*` executable and check it against `SHA256SUMS` before making it executable. macOS binaries are ad-hoc signed, not notarized. Windows is not supported yet.

[Documentation](https://firesquid6.github.io/ownhost/) · [Report an issue](https://github.com/FireSquid6/ownhost/issues)
