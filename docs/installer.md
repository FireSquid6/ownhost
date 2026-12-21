# Install or update Ownhost

Run as your normal user:

```sh
curl -fsSL https://firesquid6.github.io/ownhost/install.sh | sh
```

The installer supports Linux x86-64 and ARM64 (glibc), and Apple Silicon macOS. On Apple Silicon, use a native terminal rather than a shell running under Rosetta. Windows and Intel Macs are not supported by this installer.

The same command installs and updates `~/.local/bin/ownhost`. Add `~/.local/bin` to your shell's `PATH` if needed, or invoke `~/.local/bin/ownhost` directly. The installer does not need `sudo` for Ownhost, edit shell profiles, start Ownhost, or accept any EULA.

## Dependencies

You need `curl`, Perl with core modules, and Restic on `PATH`. If Perl or Restic is missing, the installer offers to install just the missing packages using APT (Debian/Ubuntu), DNF (Fedora), Pacman (Arch), Zypper (openSUSE), or an existing Homebrew installation on macOS. It prompts on the controlling terminal before running any package-manager command, including commands requiring `sudo`. If there is no terminal, install the dependencies yourself and rerun the installer. On NixOS, see the [Nix package instructions](../nix/README.md).

## Release selection and verification

The installer queries all pages of the `FireSquid6/ownhost` GitHub Releases API. It selects the highest published SemVer tag (with or without a `v` prefix), skipping drafts and including prereleases. Build metadata does not affect precedence; ties use the first matching release from the API. If the selected release lacks a matching asset or valid checksum, installation fails instead of falling back to an older version.

The installer checks the raw executable against its SHA-256 entry in the release's `SHA256SUMS`, then runs `--version` to check that it runs on your system and matches the tag. Only then does it replace the existing executable atomically. A failed download or check leaves the existing executable in place. The checksum detects corruption or a mismatch; it is not a signature independent of GitHub. The command above runs the script served by Ownhost's GitHub Pages site. To review it first, download it to a file and run `sh` on that file only after inspection:

```sh
curl -q --proto '=https' --proto-redir '=https' -fsSL \
  https://firesquid6.github.io/ownhost/install.sh -o install.sh && less install.sh
```

After a successful download and review, run `sh install.sh`.

Downloading to a file also lets you check the initial `curl` exit status directly; a POSIX pipeline reports the exit status of `sh`, not `curl`.

## Installer tests

Run `python3 tests/installer.py` on a Unix host with Python 3.9+, a POSIX shell, and Perl with its core modules. The tests use fake network and package commands, a temporary home directory, and a pseudo-terminal for consent checks.
