---
title: Back up and restore worlds
description: Configure Restic backups and test a restore.
---

Ownhost uses `restic` from the runtime's `PATH`. A world snapshot is not a full installation backup. Keep a separate copy of the data root, launch software, templates and external secrets.

For off-site storage, see [S3 backups](../s3-backups/).

## Configure a local destination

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

Relative paths start at the Ownhost data root. The first backup can create the repository; listing snapshots can't. Keep a backup on a separate disk.

## Preview, run and verify

In the dashboard, open a server’s **Backups** tab. Use **Preview selection** to check the paths, then **Take backup**. Once the job succeeds, refresh the list and use **Browse** to verify a snapshot contains your world. **Last successful backup** shows the newest regular snapshot found for the selected destination, excluding pre-restore safety snapshots. **Next scheduled backup** is only a plan.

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

In **Backups**, find the snapshot and select **Restore**. Keep **Restore as a new server**, enter a new ID such as `recovery`, and check the source and destination before selecting **Restore to new server**.

```sh
ownhost backups restore survival SNAPSHOT --destination local --new-id recovery --yes
```

The clone gets independent ports, no published routes and no autostart. Inspect the restored world, mods and software before starting. Standard launch files can carry over, but custom executables and extra distribution files may need a compatible `--template ID` or separate copies. Verify the job result and join the test world before reopening public access.

For an in-place restore, stop the server, check free space and make a separate known-good copy first. Omitting `--new-id` overwrites matching files after creating a pinned safety snapshot. Restore stages a full copy of the server and does **not** remove unrelated or newer extra files. Use a fresh clone if extra world files could cause problems, and retain the separate copy for an exact rollback. Don't reuse a deleted server's ID for another world in the same backup namespace.

## Protect the whole installation

For migration or rollback, stop Ownhost and copy the entire private root, including configuration, SQLite files and `.ownhost-backups/namespace`. Preserve server IDs and keep the previous executable. Test upgrades on an isolated copy with autostart, schedules and public routes disabled. Roll back with both the previous executable and the complete pre-upgrade copy, rather than running older code against a migrated database. Preserve any newer world data separately first.
