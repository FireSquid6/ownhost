---
title: Start your first server
description: Create a Vanilla server, join from a local client, and manage it from the dashboard.
---

[Initialize Ownhost](../install/) and leave the runtime running. In a second terminal under the same OS account, create and launch a Vanilla server:

```sh
ownhost servers create survival --memory-mb 4096 --hostname survival
ownhost software install survival vanilla --minecraft 1.21.1
ownhost servers start survival
ownhost servers get survival
ownhost console survival
```

Or create an empty server in the dashboard, open **Software**, install Vanilla for Minecraft 1.21.1, then start the server. The first launch downloads the required Java version if it isn't installed. Allocate a heap size appropriate for your machine; the Java process can use more memory than the configured heap.

## Join and operate

- Find `minecraft.port` in `ownhost servers get survival`. From a Minecraft Java client on the runtime machine, join `127.0.0.1:PORT` with the same Minecraft version. Ownhost controls the loopback bind address and port; don't override them in `server.properties`.
- Open the server console to follow startup and send Minecraft commands. Closing `ownhost console` does not stop Minecraft. Use `ownhost servers stop survival` or the dashboard to stop it.
- Use **Properties** and the player lists to edit saved settings. Use the correct online or offline UUID. Restart when required; a file edit doesn't prove the JVM picked it up. Pause the server before replacing worlds or files Minecraft might rewrite.
- The **Files** editor accepts UTF-8 text up to 2 MiB. Use upload/download for larger or binary files. Keep secrets outside server/template directories.

## Change the setup

Use **Launch** to change how your server starts; see [software and Java](../software/). For repeated setups use [templates](../templates/). Use [backups](../backups/) before changing software or inviting players. To let players join from the internet, see [networking and the optional relay](../networking/).
