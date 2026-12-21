---
title: Set up S3 backups
description: Back up Minecraft worlds to a private S3 bucket, optionally under a folder, and verify a restore before scheduling uploads.
---

Ownhost runs Restic on the **home runtime**, not the VPS. Restic encrypts snapshots before uploading them and reuses unchanged data. This guide uses DigitalOcean Spaces, a server named `survival`, and the default data root `~/ownhost`. Substitute your own values.

## 1. Create a private bucket and access key

1. Create a private bucket, for example `ownhost-backups`. Keep public access off. Choose a region and copy the **S3 API endpoint**, not a CDN or public file URL.
2. Create a dedicated S3 key limited to this bucket. Allow bucket listing, location lookup, and object reads, writes and deletes. Restic deletes temporary locks even before you enable pruning. Don't use an account-wide admin key.
3. Save the access key ID and secret access key in a password manager. Some providers show the secret only once.

| Provider | Example endpoint |
| --- | --- |
| DigitalOcean Spaces | `https://nyc3.digitaloceanspaces.com` |
| Amazon S3 | `https://s3.us-east-1.amazonaws.com` |
| Backblaze B2 | `https://s3.us-west-004.backblazeb2.com` |
| Cloudflare R2 | `https://ACCOUNT_ID.r2.cloudflarestorage.com` |

Use your bucket's actual region or account ID. Ownhost appends the bucket name and optional folder. Don't include either in `endpoint`. Avoid lifecycle rules that expire objects in the repository: newer snapshots can still depend on old data.

## 2. Save credentials on the home machine

Run these commands as the user that runs Ownhost. If you use a custom data root, replace `~/ownhost` here. Check that `restic version` works in the runtime's environment.

```sh
cd ~/ownhost && mkdir -p secrets && chmod 700 secrets
```

After confirming you're in the data root, create `secrets/s3-credentials` with your editor:

```sh
umask 077
nano secrets/s3-credentials
```

Use the AWS shared credentials format, even for non-AWS storage. Replace the placeholders without adding quotes:

```ini
[default]
aws_access_key_id = YOUR_ACCESS_KEY_ID
aws_secret_access_key = YOUR_SECRET_ACCESS_KEY
```

If using temporary credentials, also set `aws_session_token` and refresh the file before they expire. Ownhost reads the file for each operation, not your shell's AWS profile.

For a **new repository**, generate a separate random encryption password once. This command refuses to overwrite an existing file:

```sh
(umask 077; set -C; openssl rand -base64 32 > secrets/restic-password)
chmod 600 secrets/s3-credentials secrets/restic-password
```

:::caution[Keep an independent copy of the Restic password]
Store the password in your password manager. For an existing repository, use its original password instead of generating a new one. Replacing an S3 key does not change the encryption password. Losing the password makes the backups unreadable.
:::

Keep both files outside server and template folders. Only file paths belong in Ownhost YAML.

## 3. Add the destination

Open **Config** in the dashboard. Merge this entry into the global YAML and save it. If `backupDestinations` already exists, add `cloud` alongside the other entries rather than replacing them. You can also use `ownhost config export` and `ownhost config apply -f FILE` with the full edited configuration.

```yaml
backupDestinations:
  cloud:
    type: s3
    endpoint: https://nyc3.digitaloceanspaces.com
    bucket: ownhost-backups
    credentialsFile: secrets/s3-credentials
    passwordFile: secrets/restic-password
```

`cloud` is the name you'll use in Ownhost commands. The file paths resolve from the home data root. You can test this destination explicitly without changing your current schedule.

### Use a folder inside the bucket

**Ownhost v0.2.0 only supports the bucket root.** On builds with S3 prefix support, add this line under `cloud`, at the same indentation as `bucket`, **before the first backup**:

```yaml
    prefix: minecraft/home
```

This stores the repository at `s3://ownhost-backups/minecraft/home/`. No need to create the folder first. Use `/` between components, no leading or trailing slash, and letters, digits, underscores, hyphens or dots. Don't start a component with a dot. Omit `prefix` for the bucket root.

Changing `prefix` selects a **different repository**. It doesn't move snapshots. To keep old snapshots accessible, retain the original destination and add a second one with a different name and prefix. Use separate, non-overlapping prefixes for independent repositories. A prefix alone does not restrict what your S3 key can access.

## 4. Upload and verify a snapshot

For the first upload, stop the Minecraft server but leave the Ownhost runtime running. Preview what will be saved, especially for modded worlds. Then create the first snapshot:

```sh
ownhost backups preview survival
ownhost backups create survival --destination cloud
ownhost backups list survival --destination cloud
```

The first backup initializes the repository automatically. Listing an empty bucket before that can report `repository not initialized`. Copy a snapshot ID from the list and replace `SNAPSHOT` below. Choose an unused clone ID:

```sh
ownhost backups browse survival SNAPSHOT --destination cloud
ownhost backups restore survival SNAPSHOT --destination cloud --new-id recovery --yes
```

Check the restored world and player data in `recovery`. Keep `--new-id` for this test: omitting it targets the original server. See [testing a clone](../backups/#restore-to-a-test-clone-first) for launch requirements. These snapshots aren't a complete installation backup; [preserve the runtime root and backup namespace separately](../backups/#protect-the-whole-installation).

## 5. Schedule backups after the restore test

Merge these settings under the **global** `backups` key to run every six hours in UTC. To schedule only one server, put the same `backups` block in that server's YAML instead. Keep `backupDestinations` global.

```yaml
backups:
  destinations: [cloud]
  schedule: '0 */6 * * *'
  retention:
    keepLast: 4
    keepDaily: 7
    keepWeekly: 4
    keepMonthly: 6
```

If you already have a destination named `local` and want both, use `destinations: [local, cloud]`. Server-specific settings override global ones. Successful scheduled backups queue pruning; a snapshot is kept if it matches **any** retention window or is pinned. Check **Events** after the first scheduled run and verify each destination separately.

## Troubleshooting

- **Invalid S3 credentials file:** Check `[default]`, both key names and the runtime user's file permissions. A provider dashboard token isn't necessarily an S3 key.
- **Access denied or redirects:** Check the region, endpoint, bucket spelling and permissions. If uploads work but cleanup fails, verify delete access and object-lock settings.
- **No snapshots:** Check the destination, bucket, prefix, server ID and original `.ownhost-backups/namespace`. Don't initialize another repository until you've confirmed the location.
- **Incorrect repository password:** Restore the original password file. Don't regenerate it or delete objects in the bucket.
