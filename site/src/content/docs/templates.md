---
title: Server templates
description: Copy launch settings, software and files to new servers.
---

A template stores settings in `templates/ID/template.yaml` and files in its own `data/` directory. Keep secrets and live worlds out of templates.

## Create and copy a template

Use **Templates → New template**. Install software and set defaults under **Software**, **Files**, and **Launch**. Select the template when creating a server.

```sh
ownhost templates create fabric-base
ownhost software install fabric-base fabric --template --minecraft 1.21.1
ownhost servers create survival --template fabric-base --memory-mb 4096 --hostname survival
ownhost servers start survival
```

Each server gets its own copy and local port. Editing either the template or the server doesn't change the other. For public servers, give each [game route](../networking/#publish-a-minecraft-server) a unique label.

## Edit or inspect the source

```sh
ownhost templates export fabric-base
ownhost templates set fabric-base launch.java 21
ownhost files list fabric-base data --template
```

Apply complete template YAML with `ownhost templates apply fabric-base -f FILE`. For file operations, `--template` targets the source, not a running server. Back up template files and settings separately from [world snapshots](../backups/).

If `data/` is not empty, use a fresh template for the install. To fix the launcher on an existing server, edit that server's **Launch** settings.
