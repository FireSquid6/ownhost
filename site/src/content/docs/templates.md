---
title: Reuse a server setup with templates
description: Prepare software and default files once, then copy them to independent servers.
---

A template is a source for new servers, not a running server. Its configuration is stored in `templates/ID/template.yaml` and it has its own `data/` directory. Use it for shared launch settings, software and default files. Keep secrets and live worlds out of a reusable base.

## Create and copy a template

In the dashboard create an empty template, use **Software** to install the distribution, and use **Files** and **Launch** to set up defaults. When creating a server, select the template rather than starting empty. The CLI equivalent:

```sh
ownhost templates create fabric-base
ownhost software install fabric-base fabric --template --minecraft 1.21.1
ownhost servers create survival --template fabric-base --memory-mb 4096 --hostname survival
ownhost servers start survival
```

Each new server has an independent copy. Changes to the template don't update existing servers, and changes to a server don't update the template. The server gets its own assigned loopback port. For public servers, give each game route a unique label and follow the [relay guide](../networking/).

## Edit or inspect the source

```sh
ownhost templates export fabric-base
ownhost templates set fabric-base launch.java 21
ownhost files list fabric-base data --template
```

Apply complete template YAML with `ownhost templates apply fabric-base -f FILE`. For file operations, `--template` targets the source, not a running server. Back up template files and settings separately from [world snapshots](../backups/).

If the software installer reports that `data/` is not empty, create a fresh template rather than deleting files blindly. If a copied server has the wrong launcher, inspect **Launch** on that server; changing the source won't repair it after creation.
