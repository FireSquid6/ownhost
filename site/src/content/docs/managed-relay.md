---
title: Managed relay
description: Give friends a public Minecraft Java address without running a VPS or opening home ports.
---

The managed relay gives your Minecraft Java server a public join address. Ownhost and the world stay on your machine: keep the machine, Ownhost runtime, and server running while people play. The relay doesn't publish your admin dashboard or HTTPS services and doesn't support Bedrock.

## Choose a plan

| | Free | Paid (coming soon) |
| --- | --- | --- |
| Availability | Worldwide | United States |
| Price | Free | $5/month |
| Public servers | One across all linked machines | No server-count cap |
| Join address | A randomly assigned name such as `adjective-noun.free.ownhost.dev` | A custom name such as `world.handle.ownhost.dev` |

Players can join from anywhere and don't need an Ownhost account. You can switch which server uses the Free plan once every seven days. If you upgrade, the existing Free address still works as an alias until you delete it.

## Share a server

1. [Install Ownhost](../install/) v0.4.0 or later and [test a local Minecraft Java join](../first-server/).
2. In the local dashboard, open **Config → Proxy** and select **Link to Ownhost**. If you're already using your own VPS relay, disable it before linking.
3. Sign in to your [Ownhost account](https://ownhost.dev/account) with your email address and enter the link code shown in your local dashboard. Back in **Config → Proxy**, wait for **Relay connected**.
4. If you're on Paid, choose a handle in your Ownhost account. In the server's **Networking** tab, set the world label and select **Publish**. Start the server and test its public Java address from outside your home network. Share that address with players, not the private dashboard URL.

To use your own domain or publish HTTPS services, [bring your own relay](../proxy/) instead. Ownhost doesn't charge for bringing your own relay or require an ownhost.dev account; your VPS and domain costs are separate.
