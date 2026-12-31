# Public relay

Keep administration private unless you specifically need public access. A private-only installation needs no VPS or TLS for the tunnel: leave `proxy.enabled` and `proxy.exposeAdmin` false. Use the owner-only local socket for administration and credential recovery; use SSH to the home OS account to recover remotely. An authenticated LAN/Tailscale TCP admin listener is a separate setting and should use HTTPS.

## Pair a managed VPS

For Debian and Ubuntu, use the [VPS installer and pairing guide](../../docs/proxy-installer.md). **Config → Proxy** or `ownhost proxy prepare --host VPS --domain DOMAIN` creates a reusable, private `proxy-client.ed25519` at home. Only its public key goes into the generated VPS command. Copy the resulting pairing line from a trusted console, never from an unverified address. `ownhost proxy pair 'PAIRING LINE'` validates the home key, pins the relay fingerprint and initiates the connection with public admin disabled. Check `ownhost status` for actual connectivity. The SSH banner is an advisory version hint, not a source of permissions. The dashboard compares the advertised version to the local binary, not the GitHub release feed.

See [optional wildcard TLS at home](../../cloud/docs/src/content/docs/networking.md#automatic-wildcard-tls-at-home) for DNS-01 issuance and renewal. The VPS never needs access to the DNS API or certificate key.

## Manual bootstrap

Run on the VPS in the directory that will hold `proxy.yaml`:

```sh
umask 077
ssh-keygen -q -t ed25519 -N '' -f relay-host
ssh-keygen -lf relay-host.pub -E sha256
```

Run on home in the Ownhost data root:

```sh
umask 077
ssh-keygen -q -t ed25519 -N '' -f relay-client
```

Copy only `relay-client.pub` to the VPS beside `proxy.yaml`. Record the `SHA256:…` fingerprint of `relay-host.pub` over a trusted channel; do not trust a fingerprint fetched from an unverified network. Keep `relay-host` on the VPS and `relay-client` at home, owner-only. The relay accepts one home session authenticated as `ownhost`; there is no SSH shell or OS account to provision. Use a separate SSH port from any system SSH daemon.

`proxy.yaml` on the VPS (paths relative to this file; listener defaults shown):

```yaml
host: 0.0.0.0
sshPort: 2222
minecraftPort: 25565
httpsPort: 443
hostKeyFile: relay-host
authorizedKeyFile: relay-client.pub
```

Start `ownhost proxy --config /absolute/path/to/proxy.yaml`. The process keeps running in the foreground. Permit incoming TCP to the three configured listeners on the VPS; restrict the SSH transport port to the home egress address if practical. Use the OS's normal mechanism for binding port 443, or map 443 to an unprivileged listener at the VPS. Do not run as root just to bind 443. No inbound internet port is needed at home. The proxy logs the original TCP peer address, but does not forward player addresses to Minecraft.

Set DNS-only `*.mc.example.com` to the VPS address; publish an AAAA record only if that address actually serves the same ports. Prefer DNS-01 certificate issuance on a trusted machine. Put the wildcard certificate (including intermediates) and private key on home only, readable by the runtime user, never on the VPS. Example fields in home `config.yaml` (add to the existing configuration):

```yaml
domain: mc.example.com
adminLabel: admin
tls:
  certFile: /home/ownhost/ownhost/fullchain.pem
  keyFile: /home/ownhost/ownhost/privkey.pem
proxy:
  enabled: true
  exposeAdmin: false
  host: relay.example.net
  port: 2222
  keyFile: relay-client
  hostKey: 'SHA256:REPLACE_WITH_THE_VPS_HOST_KEY_FINGERPRINT'
```

Set each Minecraft route with `minecraft.hostname: survival` (players use `survival.mc.example.com`); set each HTTP route with `http: [{hostname: map, port: 8123}]` (clients use `https://map.mc.example.com`). The runtime only dials TCP loopback; game routes require a running server. Minecraft and HTTPS may reuse a label; each protocol's labels must be unique, and the admin label stays reserved for HTTPS. The relay receives no server inventory. For game-only installations, omit the `tls` block and leave `exposeAdmin` false; the HTTPS port will reject traffic.

For ordinary public services, home terminates HTTPS (TLS 1.2+, HTTP/1.1) and forwards HTTP to the configured loopback service. Both TLS SNI and each request's Host must name the same configured route. Replace certificate and key files via atomic renames; new public handshakes pick up valid replacements and keep using the previous pair if a renewal is temporarily invalid. Existing sessions are not renegotiated. Public HTTP services do not support CONNECT or upgrades.

To publish administration, explicitly set `proxy.exposeAdmin: true` **on home**, with `admin.host: 127.0.0.1` and `admin.tls: true`. `https://admin.mc.example.com` then carries the original TLS connection directly to that admin listener, including WebSockets. It is not sent through the HTTP service router. Admin authentication and origin checks remain the runtime's responsibility. Set `proxy.exposeAdmin: false` and apply the global config to revoke exposure and close existing forwarded streams. Toggling exposure alone leaves game and public HTTP streams connected. Changing transport, domain or listener settings recreates the tunnel and can interrupt streams. The local admin socket is never forwarded. For SSH key rotation, replace the authorized client public key or host key on its owning side and update the corresponding private key reference or fingerprint before restarting/reapplying.

## Transport proof and limits

[`mscdex/ssh2` v1.17.0](https://github.com/mscdex/ssh2/tree/844f1edfc41589737671f96a4f4e76afdf46abd4), MIT, is pinned in `bun.lock`. The standard SSH reverse TCP forwarding protocol is encrypted, pins the relay host key, and authenticates the home signing key. The two registered forward identifiers select protocol handlers, **not dial addresses**; declared origin address and port are ignored at home. Arbitrary forward requests, Unix forwarding, sessions, and unauthenticated home clients are not authorized. The relay can still disconnect or inject public traffic. It is in a position to attempt fraudulent certificate issuance via domain validation; terminating TLS at home does not eliminate that risk. Protect DNS credentials, monitor certificate issuance, and keep administration private by default.

Use a clean install with `bun install --frozen-lockfile --ignore-scripts` when building the executable to leave out SSH's optional native addons. The workspace build externalizes the optional `cpu-features` probe, so ssh2 handles its absence. Changes to installed `node_modules` in an existing checkout are not needed for this test:

```sh
bun --no-addons test packages/proxy
```

Verified on Linux with Bun 1.4.4: independent home and relay processes exchange concurrent streams through a fixed echo handler, reject bad keys, and restore connectivity after a relay process restart. Local fixtures also cover a hostile authenticated relay, fragmented Java traffic, distinct game and HTTPS routes, invalid/ambiguous routes, TLS renewal, and admin exposure with stream revocation. The tests use temporary credentials and local listeners only; `ssh-keygen` and `openssl` are fixture tools, not runtime dependencies. A local CLI smoke test also started `ownhost proxy --config` from a fresh YAML/keys fixture and verified both public ports closed unregistered streams. Full browser/CLI authentication workflows and deployment on real isolated networks are separate end-to-end checks.
