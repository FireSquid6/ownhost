---
title: Networking
description: Share a Minecraft server over a managed or self-hosted relay without opening ports at home.
---

The dashboard defaults to `127.0.0.1:8787`. For private administration, use the local socket or the [SSH tunnel from the install guide](../install/#sign-in-privately). Leave `proxy.enabled` and `proxy.exposeAdmin` off. A LAN or Tailscale admin listener is a separate setting; prefer HTTPS or a trusted encrypted tunnel rather than plaintext HTTP.

## Set up a relay

Use the [managed relay](../managed-relay/) for Minecraft Java without running a VPS or configuring DNS.

### Set up a VPS relay

For your own domain, HTTPS services, or accountless setup, [set up your own VPS proxy](../proxy/). The sections below apply to your own VPS proxy.

## Publish a Minecraft server

**Using v0.2.0?** The Networking tab and `proxy.minecraftPort` setting are not in that release. Use `ownhost servers set survival minecraft.hostname survival` or edit `minecraft.hostname` under **Servers → your server → Configuration**.

In v0.3.0 and later, open the server from **Overview** and choose **Networking**. Check **Enable public Minecraft**, enter a hostname label such as `survival`, and select **Save networking**. To remove the route, uncheck the box and save. Neither change restarts the server or changes its local port.

Copy the **Saved Java join address** to share with players. It includes a custom public port (for example, `survival.mc.example.com:25575`). If you paired an older release with a custom port, pair again or set `proxy.minecraftPort` to match the VPS. To verify the address works, join from an external network with the server running and the proxy connected. The **Network** page links to each server's route settings.

## Update or remove the relay

Run **on the VPS** to install the newest release, including prereleases, without rotating keys or changing ports. This briefly disconnects players.

```sh
curl -fsSL https://ownhost.dev/docs/install-proxy.sh | sudo sh
```

Check logs with `sudo journalctl -u ownhost-proxy.service -b`. The home dashboard compares the connected relay's reported version to the home version; older relays may not report a version. It does not poll GitHub for updates.

`sudo ownhost-proxy uninstall` preserves the configuration and identity for reinstall. Use `sudo ownhost-proxy uninstall --purge` instead to delete the managed keys and configuration. A new install after purge requires fresh pairing. Both modes leave firewall rules and the service account in place. Review those separately.

## Automatic wildcard TLS at home

Game-only setups don't need TLS certificates. For HTTPS services, use Let's Encrypt DNS-01 with [lego v5](https://go-acme.github.io/lego/) on the **home machine**. No HTTP challenge port is required. Use the DNS provider that actually hosts your zone; this isn't necessarily your VPS provider.

1. Install lego v5 and check the provider code and required environment variable names with `lego dnshelp -c cloudflare` or `lego dnshelp -c digitalocean`. Use a DNS token scoped to the necessary zone and permissions.
2. Store `NAME=value` entries in a private file such as `~/.config/ownhost/dns.env`, owned by the runtime user with mode `0600`. Keep this outside servers and templates. Only lego needs these credentials. Never put them in the dashboard, VPS command, or server environment.
3. Confirm that the base domain is correct. Review [Let's Encrypt's terms](https://letsencrypt.org/repository/). Only if you accept them, run this as the home runtime user, replacing the email and provider:

   ```sh
   ownhost --local proxy tls --dns cloudflare --email you@example.org \
     --credentials "$HOME/.config/ownhost/dns.env" --accept-tos
   ```

   The command requests `*.YOUR_BASE_DOMAIN`, stores ACME state under `.acme/` in the home data root, and configures the certificate paths. The first configuration may reconnect the relay. Existing manually managed TLS settings are not overwritten. Public admin access is not enabled.
4. For automatic renewal, schedule the **same command daily** as the runtime user. For example, add this to `crontab -e`, adjusting `PATH`, the email, provider, and `--data-dir` if using a custom root:

   ```text
   17 3 * * * PATH="$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin" ownhost --local proxy tls --dns cloudflare --email you@example.org --credentials "$HOME/.config/ownhost/dns.env" --accept-tos
   ```

   Keep the runtime running for the scheduled check. Lego decides when renewal is due. Monitor errors and certificate expiry. New public service handshakes read the renewed certificate; the admin TLS listener checks for renewal every 30 seconds.

Alternatively set `tls.certFile` and `tls.keyFile` manually to a wildcard full chain and key at home. Never give the TLS private key to the VPS.

## Publish an HTTPS service (optional)

Point `http` in a server's config to a service on home loopback:

```sh
ownhost servers set survival http '[{hostname: map, port: 8123}]'
```

With the example domain, `https://map.mc.example.com` terminates TLS at home and forwards plain HTTP to port `8123` on loopback. TLS SNI and HTTP Host must match the route. Upgrades (including WebSockets) and CONNECT are not supported for these ordinary service routes. Use unique labels within each protocol; game and HTTPS can share a label, but the admin label is reserved for HTTPS.

## Keep administration separate

Publishing game or HTTPS services never publishes the dashboard by default. If public administration is required, configure TLS on home and set `admin.host: 127.0.0.1` and `admin.tls: true`. Apply listener changes with `proxy.enabled: false`, restart the runtime, then re-enable the relay and separately opt in with `proxy.exposeAdmin: true`. The dashboard uses its own TLS connection (including its WebSockets), not the HTTP service router. Apply `proxy.exposeAdmin: false` to revoke forwarded admin access and close existing admin streams. The local socket is never forwarded.

See [troubleshooting](../troubleshooting/#a-public-route-does-not-connect) if players can't join.
