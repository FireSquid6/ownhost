---
title: Back up and restore worlds
description: Set up Restic destinations, check what will be saved, and test recovery safely.
---

Ownhost uses `restic` from the runtime's `PATH`. A world snapshot is not a full installation backup. Keep a separate copy of the data root, launch software, templates and external secrets.

## Configure a destination

Create a private password file with a long random repository password. Keep an independent copy; if you lose it, you can't recover the snapshots. Never put credentials or the repository itself inside a server/template directory. Restrict secret files to the runtime user.

Merge this into the existing global YAML using **Config** or `ownhost config export` and `ownhost config apply -f FILE`:

```yaml
backupDestinations:
  local:
    type: local
    path: /mnt/backups/ownhost
    passwordFile: /private/restic-password
backups:
  destinations: [local]
```

Relative paths resolve from the Ownhost root. The first backup can initialize a missing repository; listing snapshots can't. Keep a copy on separate storage so a failed disk doesn't take both the original and its backup. For an S3-compatible destination, use `type: s3`, `endpoint`, `bucket`, `credentialsFile` (AWS shared credentials format) and `passwordFile`; see the [S3 example](https://github.com/FireSquid6/ownhost/blob/main/docs/recovery.md#configure-a-repository).

## Preview, run and verify

```sh
ownhost backups preview survival
ownhost backups create survival --destination local
ownhost backups list survival --destination local
ownhost backups browse survival SNAPSHOT --destination local
```

By default discovery follows `launch.cwd` and looks for the configured world, standard Nether/End variants, mods, configs, properties and player lists. Add explicit server-relative paths for mod-specific worlds. A nonempty `include` list **replaces** discovery; `exclude` uses Restic patterns. Inspect the preview before assuming a world's data is covered. Check **Events** and the job result for failures at individual destinations. A snapshot can exist on one destination while another failed.

For a live backup, Ownhost sends `save-off`, waits for `save-all flush` confirmation and attempts to send `save-on` afterward even on failure. This doesn't freeze independent mod writes. For slow initial uploads, custom launchers or mods that can't safely pause writes, back up while stopped. If saving fails to resume, check the console, use `ownhost exec survival save-on` if necessary, and verify the acknowledgment.

Once you've verified your backups, set `backups.schedule` (cron in UTC, e.g. `'0 */6 * * *'`) and choose retention windows with `keepLast`, `keepDaily`, `keepWeekly`, and `keepMonthly` under `backups.retention`. Successful scheduled backups queue pruning; matching any retention window or being pinned protects a snapshot. Per-server `backups` overrides global fields; `schedule: null` disables that server's schedule. Pin important snapshots using `ownhost backups pin survival SNAPSHOT --destination local`, then refresh the list because pinning can change the snapshot ID.

## Restore to a test clone first

```sh
ownhost backups restore survival SNAPSHOT --destination local --new-id recovery --yes
```

The clone gets independent ports, no published routes and no autostart. Inspect the restored world, mods and software before starting. Standard launch files can carry over, but custom executables and extra distribution files may need a compatible `--template ID` or separate copies. Verify the job result and join the test world before reopening public access.

For an in-place restore, stop the server, check free space and make a separate known-good copy first. Omitting `--new-id` overwrites matching files after creating a pinned safety snapshot. Restore stages a full copy of the server and does **not** remove unrelated or newer extra files. Use a fresh clone if extra world files could cause problems, and retain the separate copy for an exact rollback. Don't reuse a deleted server's ID for another world in the same backup namespace.

## Protect the whole installation

For migration or rollback, stop Ownhost and copy the entire private root, including configuration, SQLite files and `.ownhost-backups/namespace`. Preserve server IDs and keep the previous executable. Test upgrades on an isolated copy with autostart, schedules and public routes disabled. Roll back with both the previous executable and the complete pre-upgrade copy, rather than running older code against a migrated database. Preserve any newer world data separately first.
