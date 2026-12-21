**Alpha software.** Test with a disposable installation before relying on Ownhost. Back up any existing data root before upgrading. A working launcher and backup fixture is not a guarantee that a particular modpack will start or restore correctly.

Ownhost includes a web dashboard and CLI, managed Temurin Java, Minecraft server and Modrinth pack installation, console and file management, Restic backups and an optional reverse relay. No system Java or Nix installation is required.

### New in 0.2.0

- Pair a Debian or Ubuntu VPS from **Config → Proxy** or `ownhost proxy prepare` and `ownhost proxy pair`. Neither private key leaves its machine. Pairing disables public admin forwarding.
- Install a dedicated systemd service with optional UFW rules, unattended setup, explicit updates and uninstall. UDP 19132 is a firewall rule only, not Bedrock forwarding.
- Check relay connectivity and version warnings in the dashboard. Existing manually configured relays can still connect; update their binary separately.
- Issue wildcard TLS certificates at home with `ownhost --local proxy tls` and lego v5. Schedule the command for renewal. [VPS and TLS guide](https://firesquid6.github.io/ownhost/networking/)

### Install or update

Linux x86-64, Linux ARM64 and Apple Silicon macOS:

```sh
curl -fsSL https://firesquid6.github.io/ownhost/install.sh | sh
```

This installs the newest published version **including prereleases**, not necessarily the version on this page. The installer checks SHA-256 and prompts before using your package manager for missing dependencies. It does not start servers or accept the Minecraft EULA.

For this exact version, download the matching `ownhost-*` executable and check it against `SHA256SUMS` before making it executable. macOS binaries are ad-hoc signed, not notarized. Windows is not supported yet.

[Documentation](https://firesquid6.github.io/ownhost/) · [Report an issue](https://github.com/FireSquid6/ownhost/issues)
