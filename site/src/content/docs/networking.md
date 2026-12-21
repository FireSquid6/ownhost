---
title: Private access and public networking
description: Keep the dashboard private and optionally publish Minecraft or HTTPS services through a VPS relay.
---

The runtime binds Minecraft to an assigned loopback port, and the dashboard defaults to `127.0.0.1:8787`. For private administration, use the local socket or the [SSH tunnel from the install guide](../install/#sign-in-privately). Leave `proxy.enabled` and `proxy.exposeAdmin` off. A LAN or Tailscale admin listener is a separate setting; prefer HTTPS or a trusted encrypted tunnel rather than plaintext HTTP.

## Set up a VPS relay

The runtime at home opens an outgoing SSH connection to a public VPS. Players connect to the VPS, so you don't need to forward internet ports at home. The relay can disrupt or inject public traffic and doesn't pass original player IPs to Minecraft. The relay does not need admin credentials or your home TLS key.

1. On the VPS, create the relay host key beside `proxy.yaml`. Record its fingerprint over a trusted channel.

   ```sh
   umask 077
   ssh-keygen -q -t ed25519 -N '' -f relay-host
   ssh-keygen -lf relay-host.pub -E sha256
   ```

2. At home, in the Ownhost data root, run `umask 077` and `ssh-keygen -q -t ed25519 -N '' -f relay-client`. Copy only `relay-client.pub` to the VPS. Keep both private keys on their respective machines with owner-only permissions. The relay doesn't require a system SSH account named `ownhost`.
3. Create `proxy.yaml` on the VPS:

   ```yaml
   host: 0.0.0.0
   sshPort: 2222
   minecraftPort: 25565
   httpsPort: 443
   hostKeyFile: relay-host
   authorizedKeyFile: relay-client.pub
   ```

   Start `ownhost proxy --config /absolute/path/to/proxy.yaml`. Use a different SSH port than the VPS system SSH daemon. Allow the configured TCP ports on the VPS; restrict the SSH transport port to the home egress IP if practical. Use the OS's normal mechanism to bind `443` or map it to an unprivileged listener; don't run the relay as root just for port `443`.
4. Set a DNS-only wildcard `*.mc.example.com` to your VPS. Publish IPv6 only if the same ports are reachable over IPv6. Merge the following into the **home** configuration and replace the placeholders:

   ```yaml
   domain: mc.example.com
   adminLabel: admin
   proxy:
     enabled: true
     exposeAdmin: false
     host: relay.example.net
     port: 2222
     keyFile: relay-client
     hostKey: 'SHA256:REPLACE_WITH_TRUSTED_VPS_FINGERPRINT'
   ```
5. Set a route with `ownhost servers set survival minecraft.hostname survival`. Start Minecraft if it isn't already running. Players join `survival.mc.example.com` using a Minecraft Java client. Home only dials the assigned loopback port, and the game route is available only while the server runs.

## Publish an HTTPS service (optional)

Provision a wildcard certificate for your domain (prefer DNS-01) and keep its full chain and key on the home machine, readable only as needed. Add `tls.certFile` and `tls.keyFile` to the global configuration. Never give the private key to the VPS. Point `http` in a server's config to a service on home loopback:

```sh
ownhost servers set survival http '[{hostname: map, port: 8123}]'
```

With the example domain, `https://map.mc.example.com` terminates TLS at home and forwards plain HTTP to port `8123` on loopback. TLS SNI and HTTP Host must match the route. Upgrade requests (including WebSockets) and CONNECT are not supported for these ordinary service routes. Use unique labels within each protocol; game and HTTPS can share a label, but the admin label is reserved for HTTPS. For game-only installations, omit `tls` and leave `exposeAdmin: false`.

## Keep administration separate

Publishing game or HTTPS services never publishes the dashboard by default. If public administration is required, configure TLS on home and set `admin.host: 127.0.0.1` and `admin.tls: true`. Apply listener changes with `proxy.enabled: false`, restart the runtime, then re-enable the relay and separately opt in with `proxy.exposeAdmin: true`. The dashboard uses its own TLS connection (including its WebSockets), not the HTTP service router. Apply `proxy.exposeAdmin: false` to revoke forwarded admin access and close existing admin streams. The local socket is never forwarded.

See [troubleshooting](../troubleshooting/#a-public-route-does-not-connect) if players can't join. For certificate or key rotation, see the [relay reference](https://github.com/FireSquid6/ownhost/blob/main/packages/proxy/README.md).
