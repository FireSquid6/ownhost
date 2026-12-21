---
title: Install Ownhost
description: Install the v0.1.0 prerelease, read the Minecraft EULA, and initialize a private runtime.
---

## Before you start

- **Prerelease v0.1.0:** Linux x64 and arm64 (glibc, not Alpine/musl) and macOS on Apple Silicon (use a native terminal, not Rosetta). Windows and Intel Macs are not packaged.
- You'll need `curl` and a POSIX shell. The installer checks for Perl with its core modules (process supervision) and Restic (backups). If either is missing, the installer asks before running a supported package manager, including commands that need `sudo`. Without a supported package manager or a terminal, install the dependencies yourself and rerun it.
- The packaged binary embeds its runtime and dashboard. You don't need Bun, Node.js, a system JVM, or Nix to run it.

:::caution[Use a dedicated OS account]
Run Ownhost as an unprivileged user. Every Ownhost administrator can run code as that user by installing server software or setting launch commands. Only give accounts or API tokens to people you'd trust with that OS account's shell.
:::

## Install the binary

Run as the account that will operate Ownhost, without `sudo`. You can [inspect the installer](../install.sh) before running it. Release assets are listed under [v0.1.0 on GitHub](https://github.com/FireSquid6/ownhost/releases/tag/v0.1.0).

```sh
curl -fsSL https://firesquid6.github.io/ownhost/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
ownhost --help
```

The installer writes `~/.local/bin/ownhost`. Rerun the same command to update to the highest published release version, including prereleases. It checks the selected release asset against the published checksum and verifies that the binary runs before replacing an existing copy. It doesn't start Ownhost or accept the EULA. Add the `PATH` entry to your shell startup file if you want it in future terminals.

## Read and accept the Minecraft EULA

Read the [Minecraft End User License Agreement](https://aka.ms/MinecraftEULA) before initializing. Continue only if you accept it. `ownhost init` prompts for the first administrator's email and password and asks you to explicitly accept the EULA. It does not initialize a new root without consent. For unattended initialization, `--accept-eula` records **your** explicit acceptance and must be accompanied by `--email` and `--password-file`; don't use it to bypass reading the terms.

```sh
ownhost init
ownhost runtime
```

Use an empty data directory. The default is `~/ownhost`; use `OWNHOST_DATA_DIR` or `--data-dir PATH` consistently on initialization, runtime, and local CLI commands to select a different location. The runtime stays in the foreground; `Ctrl+C` (SIGINT) or SIGTERM requests a graceful shutdown of the managed servers.

## Sign in privately

Open **http://127.0.0.1:8787** on the runtime machine and sign in with the administrator you created. From a different computer, keep administration private with an SSH tunnel:

```sh
ssh -N -L 8787:127.0.0.1:8787 USER@HOME_HOST
```

Open the same loopback URL on your computer while the tunnel is connected. Avoid sending admin credentials over unencrypted HTTP on a network. See [networking](../networking/) for the difference between game access and admin access.

Next: [start your first server](../first-server/).
