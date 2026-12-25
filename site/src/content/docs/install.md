---
title: Install Ownhost
description: Install Ownhost, create an admin account, and sign in.
---

## Before you start

- **Prerelease:** Linux x64 and arm64 (glibc, not Alpine/musl) and macOS on Apple Silicon (use a native terminal, not Rosetta). Windows and Intel Macs are not packaged.
- You need `curl` and a POSIX shell. The installer checks for Perl with its core modules and Restic. If either is missing, it asks before installing them, including before using `sudo`. If the installer can't prompt or doesn't support your package manager, install the missing tools yourself and rerun it.
- The binary includes the runtime and dashboard. It doesn't require Bun, Node.js, a system JVM, or Nix.

:::caution[Use a dedicated OS account]
Run Ownhost as an unprivileged user. Every Ownhost administrator can run code as that user by installing server software or setting launch commands. Only give accounts or API tokens to people you'd trust with that OS account's shell.
:::

## Install the binary

Run as the account that will operate Ownhost, without `sudo`. You can [inspect the installer](../install.sh) before running it. Release assets are listed on [GitHub Releases](https://github.com/FireSquid6/ownhost/releases).

```sh
curl -fsSL https://firesquid6.github.io/ownhost/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
ownhost --help
```

The installer writes `~/.local/bin/ownhost`. Rerun it to install the latest published version, including prereleases. It checks the checksum and runs the new binary before replacing an existing copy. To keep `ownhost` on your `PATH`, add the `export` line to your shell startup file.

## Read and accept the Minecraft EULA

Read the [Minecraft EULA](https://aka.ms/MinecraftEULA) and continue only if you accept it. `ownhost init` asks for an admin email, password, and EULA acceptance. For unattended setup, pass `--accept-eula` only after accepting the terms, along with `--email` and `--password-file`.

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
