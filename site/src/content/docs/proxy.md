---
title: Set up the VPS proxy
description: Install and pair the Ownhost proxy, configure DNS, and test a Minecraft connection.
---

The VPS runs the proxy. Ownhost and Minecraft stay on your home machine. The home machine opens an SSH tunnel to the VPS, so you don't need to open inbound ports at home. The dashboard stays private. Bringing your own relay is free and doesn't require an ownhost.dev account. For a hosted address and no VPS setup, use the [managed relay](../managed-relay/) instead.

## Before you start

- A running [Ownhost installation](../install/) and a [Minecraft Java server you can join locally](../first-server/).
- A Debian or Ubuntu VPS with a public IPv4 address, systemd, `curl`, and root or `sudo` access. The installer supports x86-64 and ARM64.
- DNS access for a domain you control. The examples use `mc.example.com` as the base domain.

Use a VPS you trust. The proxy can disrupt or inject public traffic and does not pass player IPs through to Minecraft. Keep the home client private key and any HTTPS private key on the home machine.

## 1. Generate the installer command at home

In the Ownhost dashboard, open **Config → Proxy**. Enter the VPS IPv4 address or hostname and your base domain, then select **Generate installer command**. Copy the command. From the CLI, the equivalent is:

```sh
ownhost proxy prepare --host 192.0.2.10 --domain mc.example.com
```

Replace both example values. The generated command contains the home client's **public** key, not its private key.

## 2. Install on the VPS and allow traffic

Run the generated command in a trusted SSH session on the VPS, not on the home machine. It installs the `ownhost-proxy` service without changing the VPS's regular SSH configuration. Keep your normal SSH access open.

Allow these inbound TCP ports in the VPS provider firewall and the VPS's own firewall:

| Port | Used for |
| --- | --- |
| `2222` | The tunnel from home. Restrict it to your home public IP if practical. |
| `25565` | Minecraft Java players. |
| `443` | Public HTTPS. Only allow it if you'll publish an HTTPS service. |

If UFW is active, the installer can add local rules, but it does not change the provider firewall. Its optional UDP `19132` rule does not enable Bedrock: the proxy forwards TCP only.

## 3. Pair from home

Copy the complete `ownhost-proxy-v1 …` line from your VPS session. On the home machine, paste it into **Config → Proxy → Pairing output** and select **Pair proxy**. The CLI equivalent is `ownhost proxy pair 'PASTE THE WHOLE LINE HERE'`.

Only use pairing output from your own trusted session. Pairing pins the VPS identity, replaces any existing pairing, and disables public admin access. Wait for **Proxy connected**. If it stays disconnected, check TCP `2222` and run `sudo journalctl -u ownhost-proxy.service -b` on the VPS.

## 4. Add DNS and test a join

Create a DNS-only wildcard A record for `*.mc.example.com` pointing to the VPS's IPv4 address. If you have a separate VPS hostname, you can use a CNAME instead. Don't enable HTTP CDN proxying on the record.

[Publish a Minecraft server](../networking/#publish-a-minecraft-server) with a label such as `survival`. Start it and join `survival.mc.example.com` from a Minecraft Java client outside your home network. Use the saved join address if you picked a custom port. **Proxy connected** confirms the tunnel is up; a successful join also checks DNS, the public listener, and the game route. Java-only forwarding needs no TLS certificate.

If the join fails, see [public route troubleshooting](../troubleshooting/#a-public-route-does-not-connect). For custom ports, unattended installs, or other VPS operating systems, see the [installer reference](https://github.com/FireSquid6/ownhost/blob/main/docs/proxy-installer.md) and [manual setup](https://github.com/FireSquid6/ownhost/blob/main/packages/proxy/README.md). For [updates and removal](../networking/#update-or-remove-the-relay) or [HTTPS setup](../networking/#publish-an-https-service-optional), see Networking.
