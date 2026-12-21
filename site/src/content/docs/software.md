---
title: Software, Java and Modrinth
description: Install Vanilla, Paper, loaders or Modrinth packs, and choose a JVM or a custom command.
---

## Install server software

Create a blank server or template and open **Software**. A server must be stopped and its `data/` directory empty except for Ownhost's generated `eula.txt`. Installers set up new software; they don't upgrade or migrate an existing world. Install only trusted software, mods and packs: they can run code with the runtime user's privileges.

```sh
ownhost software install survival paper --minecraft 1.21.1
```

| Distribution | Choice |
| --- | --- |
| Vanilla | Mojang's server JAR for the selected Minecraft release. |
| Paper | Optional `--version` pins the Paper build number. |
| Fabric | Optional `--version` pins the loader. The first start may fetch more libraries. |
| Forge or NeoForge | Optional `--version` pins the loader. Set any Java override before installing; the installer runs in staging and modern loaders use a Java args file. |
| Modrinth | Installs Minecraft and supported loaders from the pack metadata. |

If an install fails, read the job error and retry on the empty target. For background installation add `--detach`; use the returned job ID with `ownhost jobs wait JOB_ID --follow`.

## Install a Modrinth pack

In **Software**, browse popular packs, search, paste a Modrinth project or version URL, or upload a `.mrpack`. With the CLI:

```sh
ownhost modrinth search exploration
ownhost software install adventure modrinth --project 'https://modrinth.com/modpack/SLUG'
```

For a local file, replace `--project ...` with `--upload ./pack.mrpack`. For a file already in the server or template's **Files**, use `--file pack.mrpack`; this path is relative to that target's root and outside `data/`. Supply exactly one source. An uploaded archive stays on the target for retries; remove it once you no longer need it. To pin a pack from a project, pass a Modrinth version ID with `--version`.

Ownhost supports Modrinth packs based on Vanilla, Fabric, Forge or NeoForge, applies common overrides before server overrides, and skips optional and client-only files. Quilt and unknown loaders are unsupported. Make sure clients use a matching pack. Use **Files** to manage individual mods; Ownhost doesn't update installed packs in place.

## Choose Java

In **Launch**, `java: auto` uses `minecraftVersion` as a hint and provisions a managed Temurin JDK if needed. This setting doesn't change the Minecraft version installed on disk.

| Minecraft release | Automatic Java major |
| --- | ---: |
| 26.1 or newer | 25 |
| 1.20.5 through 1.21.x | 21 |
| 1.18 through 1.20.4 | 17 |
| 1.17.x | 16 |
| Older releases | 8 |
| Unset or unrecognized, including snapshots | 25 |

If a loader needs a different major, set `launch.java`, for example `21`. To use an existing executable on the runtime host, set `launch.javaPath` to its absolute path instead. External Java takes precedence and isn't managed by Ownhost. Restart the server to apply a launch change.

The console's **Java** pane and the **Java** page show shared JDKs. Existing installs are used offline, and updates are manual. Stop servers that use a major before updating it. Removal requires that no server or template references the major. Clearing the shared download cache does not remove installed JDKs or server files.

```sh
ownhost java list --check
ownhost java install 25
ownhost java install 25 --update
ownhost cache info
```

## Supply your own launcher

For a manual JAR, create an empty server and upload the file to `data/server.jar`. Then configure **Launch** or use the CLI:

```sh
ownhost servers create manual
ownhost files upload manual data/server.jar ./server.jar
ownhost servers set manual launch '{mode: jar, jar: server.jar, minecraftVersion: "1.21.1"}'
```

`mode: args` uses a Java `argsFile` instead of `jar`. Both paths are relative to `launch.cwd`, which defaults to `data/`. The Java modes set `-Xmx` from `memoryMB`, accept `jvmArgs`, and default to `nogui` if `args` is empty.

`mode: custom` runs `executable` directly with separate `args` and optional `env`, not through a shell. `{java}`, `{memory}`, `{port}`, and `{serverDir}` supply managed Java, heap MiB, the assigned port, and the absolute `data/` path respectively. Custom mode only resolves Java if `{java}` is used. Keep the process in the foreground and bind `127.0.0.1` at the assigned port. `readiness: tcp` only checks the listener; use stopped backups if your program cannot acknowledge Minecraft save commands. Earlier development builds' `runtime/flake.nix` launchers are not migrated; replace them with explicit launch settings.
