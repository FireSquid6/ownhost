---
title: Private access and public networking
description: Pair an Ubuntu or Debian VPS and optionally publish Minecraft or HTTPS services without opening ports at home.
---

The dashboard defaults to `127.0.0.1:8787`. For private administration, use the local socket or the [SSH tunnel from the install guide](../install/#sign-in-privately). Leave `proxy.enabled` and `proxy.exposeAdmin` off. A LAN or Tailscale admin listener is a separate setting; prefer HTTPS or a trusted encrypted tunnel rather than plaintext HTTP.

## Set up a VPS relay

Home opens an outgoing authenticated SSH tunnel. Players connect to the VPS; don't open inbound internet ports at home. The relay can disrupt or inject public traffic and doesn't pass original player IPs to Minecraft. It receives neither admin credentials nor your home TLS key.

1. On home, open **Config → Proxy**. Enter the VPS IPv4 address or hostname and a base domain you control, such as `mc.example.com`. Select **Generate installer command**. The CLI equivalent is:

   ```sh
   ownhost proxy prepare --host 192.0.2.10 --domain mc.example.com
   ```

2. Run the generated command in a **trusted SSH session on the VPS**, not at home. Use an Ubuntu or Debian x86-64 or ARM64 VPS with systemd, curl and root access. The command contains just a public key and public routing details. The installer generates a separate relay identity and runs the service as `ownhost-proxy`. It doesn't edit system SSH.
3. When prompted, allow the rules in active UFW if appropriate. In the provider firewall (e.g. DigitalOcean Cloud Firewall), allow inbound TCP `2222` (tunnel), `25565` (Java) and `443` (HTTPS). Restrict `2222` to home egress IPs if practical. UFW can also open UDP `19132`, but this relay **does not forward Bedrock or other UDP traffic**. Never disable your regular SSH access.
4. Copy the whole `ownhost-proxy-v1 …` line from the VPS session back to **Config → Proxy → Pair proxy** or run `ownhost proxy pair 'PASTE THE WHOLE LINE HERE'` on home. This pins the VPS identity, replaces existing relay settings and turns public admin forwarding **off**. Do not accept a pairing line from an untrusted source. Check for **Proxy connected**; saving a pairing is not proof of connectivity.
5. Create a DNS-only wildcard A record `*.mc.example.com` pointing to the VPS IPv4 address (or a CNAME to a separate VPS hostname). Don't enable an HTTP-only CDN proxy. Then [publish a Minecraft server](#publish-a-minecraft-server).

For unattended installation, append `--non-interactive --ufw` to the generated command to configure active UFW, or `--non-interactive --no-ufw` to skip firewall changes. For cloud-init running as root, omit `sudo`. The installer never enables an inactive firewall. For custom ports and managed file paths see the [installer reference](https://github.com/FireSquid6/ownhost/blob/main/docs/proxy-installer.md). For other operating systems, see [manual relay setup](https://github.com/FireSquid6/ownhost/blob/main/packages/proxy/README.md).

## Publish a Minecraft server

**Using v0.2.0?** The Networking tab and `proxy.minecraftPort` setting are not in that release. Use `ownhost servers set survival minecraft.hostname survival` or edit `minecraft.hostname` under **Servers → your server → Configuration**.

On builds with the Networking tab, open **Servers → your server → Networking**. Check **Enable public Minecraft**, enter just the hostname label (for example, `survival`), and select **Save networking**. This works while the server is running and does not restart it. To remove the public route, uncheck the box and save again. The server's loopback port and other settings are unchanged.

Copy the **Saved Java join address** to share with players. A nondefault public Minecraft port from pairing is included (for example, `survival.mc.example.com:25575`). If you paired an older version with a custom port, pair again or set `proxy.minecraftPort` in global configuration to match the VPS. The saved address is not a connectivity check: the proxy must be connected, the server must be running, and DNS and firewall settings must be correct. The **Network** page links configured Minecraft routes back to their server's Networking tab.

## Update or remove the relay

Run **on the VPS** to install the newest release, including prereleases, without rotating keys or changing ports. This briefly disconnects players.

```sh
curl -fsSL https://firesquid6.github.io/ownhost/install-proxy.sh | sudo sh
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
