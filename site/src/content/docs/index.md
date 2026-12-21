---
title: Ownhost
description: Install and operate your own Minecraft Java servers with Ownhost.
template: splash
hero:
  title: Your machine. Your Minecraft servers.
  tagline: Run Minecraft Java servers at home. Manage software, worlds and backups from a private dashboard or the command line.
  image:
    file: ../../assets/home-server.svg
    alt: ''
  actions:
    - text: Install Ownhost
      link: ./install/
      icon: right-arrow
    - text: View on GitHub
      link: https://github.com/FireSquid6/ownhost
      icon: github
      variant: minimal
---

## Start privately, publish when ready

Ownhost runs the dashboard and the game servers on your machine. It downloads Java and server software as needed. You don't need a system JVM, Nix, or a public port at home. A separate VPS relay is optional and can publish games without exposing your dashboard.

- [Install Ownhost](./install/) and [start your first server](./first-server/).
- [Choose software and Java](./software/), including Modrinth packs, or [reuse a setup with templates](./templates/).
- [Use the CLI](./cli/) for day-to-day administration and automation.
- [Back up and recover a world](./backups/) before [publishing it through a relay](./networking/).

:::caution[Prerelease v0.2.0]
Test with a disposable world first. Verify a restore on your own setup before entrusting Ownhost with irreplaceable data.
:::
