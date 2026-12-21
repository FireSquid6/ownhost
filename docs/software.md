# Server software and Java

Ownhost runs a foreground process directly. You don't need Nix, Git, or a system JVM. Linux currently requires Perl with its core modules for process supervision, and Restic for backups. Run Ownhost under a dedicated unprivileged account. **Install only trusted software:** servers, pack overrides, mods, Java distributions, Forge installers and custom commands can run code with that account's access. Checksums detect damaged or mismatched files; they do not establish that the publisher is trustworthy.

## Choose software

Create a blank server or template, then open **Software**. Pick the distribution and Minecraft version, or use Modrinth. A server must be stopped, and `data/` must be empty except for Ownhost's generated `eula.txt`. To start with an installed template, copy it when creating a server instead of installing again. No update or migration of an existing server is attempted.

```sh
ownhost templates create base
ownhost software install base fabric --template --minecraft 1.21.1
ownhost servers create survival --template base
ownhost servers start survival
```

- **Vanilla** uses Mojang's version manifest and server JAR. Not every historical client release has a server download.
- **Paper** uses the PaperMC Fill API. Supply a build number with `--version` to pin the build.
- **Fabric** uses Fabric Meta to select a compatible loader and server launcher. `--version` selects the loader. The launcher may download additional libraries on first boot.
- **Forge / NeoForge** download an installer and run its headless server installation in staging. Select the loader version with `--version` or use automatic selection. Set any Java override **before** installation. Modern loaders use an argument file; legacy Forge can use a JAR. Unrecognized installer layouts fail without replacing the target.
- **Custom JAR**: skip the installer. Upload the file to `data/server.jar` and set `launch.minecraftVersion` to a string such as `"1.20.5"` so Ownhost can choose Java. For a different filename, set `launch.jar`.

Installations run as jobs. Use `--detach --json` to obtain a job ID and `ownhost jobs wait ID --follow` to watch it. Download and extraction messages identify the current phase. If a provider doesn't send a length, the byte count is meaningful even when the percentage isn't available. The runtime stages files before publishing the launch configuration. If a download fails, inspect the job error and retry on the empty target. Existing server and pack updates are not supported.

## Modrinth

Browse popular packs or search, paste a Modrinth project or version URL, or upload a local `.mrpack`. CLI alternatives, each for a **different empty target**:

```sh
ownhost modrinth search
ownhost modrinth search exploration
ownhost software install first modrinth --project 'https://modrinth.com/modpack/SLUG'
ownhost software install second modrinth --project PROJECT_ID --version VERSION_ID
ownhost software install third modrinth --upload ./my-pack.mrpack
ownhost software install fourth modrinth --file pack-already-uploaded.mrpack
```

The archive path for `--file` is relative to the selected server or template, outside `data/`. Remove the uploaded archive with the file manager once it's no longer needed. Ownhost reads Minecraft and loader versions from the pack, installs the declared Vanilla, Fabric, Forge or NeoForge base, includes required server files, and applies `overrides/` then `server-overrides/`. Client-only and optional files are skipped. Quilt and unknown dependency combinations, unsupported mirrors, conflicts with installer files, and unsafe archive paths are rejected. Individual mods are still managed as ordinary files.

## Java selection

Set **Launch** on a server or template. An explicit `javaPath` overrides the managed major. Otherwise `java: auto` uses the first matching row:

| Minecraft release | Java |
| --- | ---: |
| 26.1 and newer | 25 |
| 1.20.5 and newer | 21 |
| 1.18 and newer | 17 |
| 1.17.x | 16 |
| Older releases | 8 |
| Unset or unrecognized (including snapshots) | 25 |

The version is a hint, not a game update. Some loaders and packs need a different JDK. Use `launch.java: 21` to pin a major, or `launch.javaPath: /opt/my-jdk/bin/java` for an existing Java executable **on the runtime machine**. The latter can be your own extracted distribution. External JVMs are not downloaded, updated or deleted by Ownhost. Use only one override at a time. Restart to apply launch changes.

Open the **Java** pane on the server console to manage the shared JDKs. Downloads use Adoptium's Temurin JDK metadata and verify the published SHA-256 before activation. The runtime installs missing majors on demand; existing JVMs work offline. Update checks and updates are manual. Retired Java releases may have security issues or be unavailable on some architectures. Don't expose an obsolete server to untrusted players without evaluating that risk.

```sh
ownhost java list --check
ownhost java install 25
ownhost java install 25 --update
ownhost java remove 16 --yes
ownhost cache info
ownhost cache clear --yes
```

Stop servers using a major before updating it. Removal requires that no server or template references it. Old generations may be retained until removal. Shared artifacts under `cache/downloads/` are independent of installed JDKs under `java/` and of server files. Clearing the cache does not delete either. The cache covers Ownhost downloads, not arbitrary third-party installer or launcher network access.

## Launch examples

Edit the `launch` mapping in `ownhost.yaml` or `template.yaml`. In the **Launch** editor, edit only the contents of the mapping. Vanilla-style JAR:

```yaml
launch:
  mode: jar
  minecraftVersion: "1.21.1"
  java: auto
  jar: server.jar
  jvmArgs: ["-Dfile.encoding=UTF-8"]
  args: [nogui]
```

`mode: args` replaces `-jar FILE` with `@FILE` from `argsFile`, relative to `cwd`. Both Java modes supply `-Xmx` from `memoryMB` and default to `nogui` when `args` is empty. For exact argument control, use `custom` with `executable: "{java}"`. A non-Java example:

```yaml
readiness: tcp
launch:
  mode: custom
  executable: /opt/pumpkin/pumpkin
  cwd: .
  args: []
  env:
    EXAMPLE_PORT: "{port}"
    EXAMPLE_DATA: "{serverDir}"
```

The example variables illustrate substitution; they are **not** Pumpkin configuration keys. Configure the chosen program to listen on `127.0.0.1` at the assigned port, stay in the foreground and accept console input. `tcp` only checks that the port opens. Live backups require Minecraft's save commands and recognizable acknowledgments; back up other programs while stopped.

Arguments are separate strings, not shell source. `{java}` resolves the selected Java executable, `{memory}` the numeric heap in MiB, `{port}` the assigned port and `{serverDir}` the absolute `data/` directory. Custom mode never provisions Java unless it uses `{java}`. Bare executable names use `PATH`; relative executable paths use `data/`. The working directory must exist under `data/`. No pipes, shell expansion or quoting are added. See [process supervision](../packages/runtime/process-supervision.md).

Earlier development builds' `runtime/flake.nix` files are not read or migrated. Before upgrading, back up the installation, disable autostart, replace the old launcher with explicit `launch` settings and check all paths. Keep portable software and templates separate from world-only backups.
