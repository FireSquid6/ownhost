**Alpha software.** Test with a disposable installation before relying on Ownhost. Back up any existing data root before upgrading. A working launcher and backup fixture is not a guarantee that a particular modpack will start or restore correctly.

Ownhost includes a web dashboard and CLI, managed Temurin Java, Minecraft server and Modrinth pack installation, console and file management, Restic backups and an optional reverse relay. No system Java or Nix installation is required.

### New in 0.5.0

- The dashboard, console and file editor now use a warm green theme. Switch between light and dark with the sun or moon button, even before signing in. Your browser remembers your choice.
- The redesigned website and documentation explain how friends can join without port forwarding, compare relay plans and help you pick the right download for your computer.
- Contributors can run `./dev.sh` to start a separate local Ownhost installation with live reload for the dashboard, website and docs.

### Install or update

Linux x86-64, Linux ARM64 and Apple Silicon macOS:

```sh
curl -fsSL https://firesquid6.github.io/ownhost/install.sh | sh
```

This installs the newest published version **including prereleases**, not necessarily the version on this page. The installer checks SHA-256 and prompts before using your package manager for missing dependencies. It does not start servers or accept the Minecraft EULA.

For this exact version, download the matching `ownhost-*` executable and check it against `SHA256SUMS` before making it executable. macOS binaries are ad-hoc signed, not notarized. Windows is not supported yet.

[Documentation](https://firesquid6.github.io/ownhost/) · [Report an issue](https://github.com/FireSquid6/ownhost/issues)
