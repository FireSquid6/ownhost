# Backup, restore and rollback

## Configure a repository

Create a private file containing a long random repository password. Keep an independent copy outside the installation. **Without it encrypted snapshots cannot be recovered.** Never place repository credentials, private keys or the repository itself under a server or template directory.

Merge the following into the existing global YAML through **Config** or `ownhost config export` followed by `ownhost config apply -f FILE`. Paths here are examples. Relative backup paths resolve from the Ownhost data root. The runtime initializes a missing repository when taking a backup; it does not initialize a repository just to list snapshots.

```yaml
backupDestinations:
  local:
    type: local
    path: /mnt/backups/ownhost
    passwordFile: /private/restic-password
  spaces:
    type: s3
    endpoint: https://nyc3.digitaloceanspaces.com
    bucket: example-minecraft
    credentialsFile: /private/aws-credentials
    passwordFile: /private/spaces-password
backups:
  destinations: [local, spaces]
  schedule: '0 */6 * * *'
  timeoutSeconds: 300
  retention:
    keepLast: 4
    keepDaily: 7
    keepWeekly: 4
    keepMonthly: 6
```

For [step-by-step S3 setup and a test restore](../cloud/docs/src/content/docs/s3-backups.md), see the S3 guide. Optional `prefix: minecraft/home` under `spaces` stores the repository in that bucket subdirectory. Omit it for the bucket root. Changing the prefix does not migrate existing snapshots.

Omit unused destinations. S3 uses an AWS shared credentials file with `[default]`, `aws_access_key_id`, `aws_secret_access_key` and optional `aws_session_token`. Restrict permissions to the runtime user. Verify backups before enabling automatic pruning.

Each server's `backups` mapping overrides global fields. An omitted field inherits; `schedule: null` disables automatic runs. Cron runs in UTC. One missed-run catch-up per server is queued, including for stopped servers. Manual work takes priority over waiting scheduled work. A successful scheduled backup queues pruning. Retention is the union of all configured windows and pinned snapshots.

Run `ownhost backups preview survival` first. Empty `include` selects the configured `level-name`, conventional Nether/End variants, mods, configs, properties and player lists present on disk. Additional mod-specific worlds need explicit inclusion. A nonempty `include` replaces discovery with literal server-relative files/directories, e.g. `[data/world, data/other_world, data/mods, data/config]`. `exclude` accepts Restic patterns. The default is **not** a full installation or runtime backup. Preserve templates, launch settings, custom executables, installers and external secrets separately. Default discovery follows the configured working directory. Explicit paths remain relative to the server root.

## Take and check snapshots

```sh
ownhost backups create survival --detach --json
ownhost jobs wait JOB_ID --follow --json
ownhost backups list survival --destination local
ownhost backups browse survival SNAPSHOT --destination local
ownhost backups download survival SNAPSHOT --destination local -o snapshot.tar
ownhost backups pin survival SNAPSHOT --destination local
```

A full or directory download is an uncompressed tar; a selected file is raw. Pinning and unpinning can change a Restic snapshot ID. Refresh the list afterward. Check **Events** and job results for per-destination failures. Don't assume every upload succeeded because one snapshot exists.

On live servers the runtime sends `save-off`, waits for `save-all flush` confirmation, and runs Restic directly. It attempts `save-on` even on failure. The default suspension limit is 300 seconds plus process termination and save-on confirmation time. The launcher must produce recognizable English confirmation lines. Independent mod writes are not frozen. For a slow initial transfer or a mod that cannot be quiesced, back up while stopped. If re-enabling saves fails, inspect the console immediately, send `ownhost exec survival save-on` if necessary, and verify the acknowledgment. Recovery markers survive interruptions.

## Restore safely

1. Prefer a test clone: `ownhost backups restore survival SNAPSHOT --destination local --new-id recovery --yes`. Use `--template ID` to select a different runtime or restore a custom launcher. Without a template, cloning carries over launch settings and standard JAR/library files, but custom executables and extra distribution files must be available separately. A clone gets independent ports, unpublished routes and no autostart. Inspect mods, properties and world compatibility before launching.
2. For an in-place restore, stop the server, verify available free space and preserve a separate known-good copy. Run `ownhost backups restore survival SNAPSHOT --destination local --yes`. Without `--new-id` this overwrites matching files. It stages a full copy of the server **during restore**, overlays selected snapshot content and requires a successful pinned safety snapshot before committing. Unrelated or newer extra files aren't deleted. Links and special entries are rejected. Use a clean clone when extra region files could be harmful.
3. Confirm the terminal job state, inspect logs and check the world before reopening public access. If restoration was interrupted, allow startup recovery before making further changes. The safety snapshot protects overwritten files, not files newly introduced by restoration. Use the separate complete copy when exact rollback is necessary.

Do not reuse a deleted server's ID for unrelated worlds in the same backup namespace. Repositories scope history and pruning by installation namespace and server ID, not by display name.

## Upgrade or roll back the installation

Stop Ownhost cleanly, verify no guard or Minecraft process remains, and copy the entire private root, including SQLite sidecars, backup namespace and configuration, to independent storage. Record the previous Nix package path and retain it with a GC root. Start the new executable against a **copy** first, with autostart, schedules and public exposure disabled and isolated repository destinations. Validate login, server discovery, a disposable restore and the proxy policy. SQLite migrations run at startup. To roll back, stop the new runtime and restore the complete pre-upgrade root with the previous executable; don't run old code against a migrated database. Preserve any newer world data separately before replacing the root.
