# Ownhost with Nix

Nix is optional: use a Nix installation with `nix-command` and `flakes` enabled for the dev shell or packaged build. The flake pins `NixOS/nixpkgs` by GitHub revision and content hash. It exposes a dev shell and package on `x86_64-linux`, `aarch64-linux` and `aarch64-darwin`. The current `bun-deps` hash was verified natively on `x86_64-linux` with Nix 2.35.6; the two ARM hashes were computed with the pinned Bun's `--cpu` and `--os` flags, not verified with native builds. Intel macOS is not offered by the pinned Bun package.

## Develop and verify

Run from the repository root in a clean checkout. `path:.` also works with unstaged files. The package derivation includes only the root build files and the five workspace trees, excluding generated directories and hidden files. Nix still snapshots the directory named by `path:.` before applying that filter, so use a clean checkout for release builds and keep worlds, credentials and other private data outside it.

```sh
nix develop path:. --command bash -ec '
  bun --version
  node --version
  restic version
  rclone version
  ssh -V
  openssl version
  perl -e "print qq(Perl ready\n)"
  bun install --frozen-lockfile --linker hoisted --ignore-scripts --no-env-file
  bun run check
  bun run build
  test -s packages/web/dist/index.html
  ./dist/ownhost --help
  bun test
'
```

Build from the checkout, then smoke-test the packaged release from outside it without inheriting local Bun, Node, profiles or credentials. These checks do not launch an initialized installation, browser or Minecraft server.

```sh
nix build path:.#bun-deps --no-link -L
pkg=$(nix build path:. --no-link --print-out-paths -L)
nix build path:. --offline --rebuild --no-link -L
nix run path:. -- --help

(
  set -eu
  scratch=$(mktemp -d)
  trap 'rm -rf "$scratch"' EXIT
  cd "$scratch"
  ownhost() { env -i HOME="$scratch" PATH= "$pkg/bin/ownhost" "$@"; }
  ownhost --help
  ownhost runtime --help
  ownhost proxy --help
  if ownhost --json --data-dir "$scratch/data" init </dev/null >init.log 2>&1; then exit 1; fi
  grep -F -- '--accept-eula' init.log
  test ! -e "$scratch/data"
  if ownhost --data-dir "$scratch/data" runtime >runtime.log 2>&1; then exit 1; fi
  grep -F 'Run ownhost init first' runtime.log
  if ownhost proxy --config "$scratch/missing.yaml" >proxy.log 2>&1; then exit 1; fi
  grep -F 'missing.yaml' proxy.log
)
```

`bun-deps` is a fixed-output install from the locked root and workspace manifests. It may access the registry; the ordinary package derivation does not install anything or need network access. The first build can also fetch Nix inputs and toolchain substitutes. The offline rebuild uses those already-realized inputs and checks the package against the first build. Leave Nix sandboxing enabled where supported.

Only `bin/ownhost` is the public entry point: it wraps the compiled Bun executable to supply Perl and Restic on `PATH`. Node and Vite are build-time tools. The executable serves the embedded SPA; no separate web server or systemd service is needed. A released Nix package requires its store closure, not just the copied launcher script. A standalone Bun build used without Nix relies on host tools on `PATH`, including Perl and Restic for features that use them.

## Java and Minecraft launches

Ownhost launches a server JAR, a Java argument file, or a custom executable directly. Servers do not need Git, Nix, or per-server flakes. Java launches can use `launch.java: auto` to select a major from the Minecraft version, or set `launch.java` to a specific major. Ownhost downloads Eclipse Temurin on demand and shares it under `<data-dir>/java`; the first download or an explicit update needs network access. Use `ownhost java list`, `ownhost java install 21`, or `ownhost java install 21 --update` against a running installation to manage it.

To use a JVM you supply, set `launch.javaPath` to the absolute path of its executable (`bin/java`), not the JDK directory. On NixOS, use a Nix-provided Java executable here if the upstream Temurin binary cannot run with the host's dynamic linker. A custom launch can instead run an executable on `PATH` or use an explicit path; it does not provision managed Java unless it uses the `{java}` placeholder.

## Runtime, recovery and rollback

For an authorized live check, use a new temporary `--data-dir` and a disposable administrator. Read <https://aka.ms/MinecraftEULA>; only explicitly consent if you accept it. Run `ownhost --data-dir "$scratch/data" init` and `ownhost --data-dir "$scratch/data" runtime` from outside the source tree. While it is running, open `http://127.0.0.1:8787` and compare the signed-in view with `ownhost --data-dir "$scratch/data" --local status`. Verify unauthorized API calls fail; stop the runtime with Ctrl-C, restart, and confirm the same installation is used. Proxy listener checks should use disposable keys, a loopback bind and distinct unprivileged ports via `ownhost proxy --config /absolute/path/to/proxy.yaml`. Use a real test client and a disposable Java/modded server for release verification, not a personal world.

Before upgrading, stop the runtime cleanly, save a separate copy of the whole installation (including SQLite and YAML), and keep the previous Nix build linked as a GC root. Restic snapshots cover configured server content, not the entire installation. Inspect `ownhost backups list SERVER`, then test recovery with `ownhost backups restore SERVER SNAPSHOT --destination DEST --new-id RECOVERY --yes` before relying on an in-place restore. On rollback, stop the upgraded runtime and run the previous binary against a copy of the pre-upgrade data; do not assume newer database migrations can be read by older releases.

## Updating the locked dependencies

Coordinate changes to `bun.lock` and the workspace manifests before building. On each supported system, set its entry in `nix/bun-deps-hashes.nix` to `sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=`, run `nix build path:.#bun-deps --no-link -L`, and use Nix's reported `got:` hash. Then run the release verification above. If Nix reports an install failure instead of a hash mismatch, resolve that first; do not bypass the lockfile or re-enable dependency lifecycle scripts.
