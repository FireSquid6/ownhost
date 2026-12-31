# Install the Ownhost VPS relay

Use a Debian or Ubuntu VPS running systemd on x86-64 or ARM64. Keep Ownhost and the private home client key on the home machine. The relay exposes no shell and does not change the VPS's system SSH configuration.

1. In Ownhost **Config → Proxy**, enter the VPS's public IPv4 address or DNS hostname and your base domain (for example, `mc.example.com`). Copy the generated install command. The CLI equivalent is `ownhost proxy prepare --host VPS_HOST --domain BASE_DOMAIN`.
2. Run that command on the VPS. It passes `--host`, `--domain` and a quoted `--public-key 'ssh-ed25519 …'` to the installer. Pass **only** the generated public key, without a comment. The installer prints instructions to stderr and writes one `ownhost-proxy-v1 …` pairing line to stdout.
3. Copy the line from your trusted VPS console or SSH session and paste it into **Config → Proxy** on home, or run `ownhost proxy pair 'ownhost-proxy-v1 …'`. This replaces any active pairing. Check that the relay shows as connected. The fingerprints bind pairing to this VPS and this home key; do not accept a line from an untrusted source. Public admin exposure is off by default.

The default incoming TCP ports are `2222` for the SSH transport, `25565` for Minecraft Java, and `443` for HTTPS. On first install you may override them with `--ssh-port`, `--minecraft-port` and `--https-port`; choose distinct ports that aren't used by other services. Permit the chosen TCP ports in your VPS provider's firewall and local firewall. Restrict the transport port to your home egress IPv4 address if practical. Nothing needs to be opened at home.

If UFW is active, the installer asks whether to allow those TCP ports plus UDP `19132`. This UDP rule is **firewall-only**: the relay does not forward Bedrock traffic. For unattended installs use `--non-interactive --ufw` to add the rules, or `--non-interactive --no-ufw` to leave UFW untouched. `--non-interactive` by itself leaves UFW untouched. The installer never enables UFW, removes rules, or changes the provider firewall. Check installer diagnostics if a rule could not be added.

Create a DNS-only wildcard record, e.g. `*.mc.example.com` pointing at the VPS IPv4 address. Set each Minecraft server's route label in Ownhost, e.g. `survival` for `survival.mc.example.com`. If you publish HTTPS, configure a suitable wildcard certificate and key **on home only**. Use [home-side automatic TLS](../cloud/docs/src/content/docs/networking.md#automatic-wildcard-tls-at-home) for DNS-01 issuance and scheduled renewal. The VPS installer does not provision TLS. Run `sudo journalctl -u ownhost-proxy.service -b` on the VPS if the relay does not start or the home connection does not come up.

## Update, restore or remove

```sh
curl -fsSL https://firesquid6.github.io/ownhost/install-proxy.sh | sudo sh
```

Run this on the VPS without first-install arguments. It selects the highest published SemVer release (prereleases included), checks the binary against that release's `SHA256SUMS`, checks its reported version, and restarts the relay. It does not fall back to another release if verification fails. If the replacement fails to start listening, the installer restores the previous executable, service files, and running state. An update briefly interrupts existing connections. Run `sudo journalctl -u ownhost-proxy.service -b` for failure details. Only missing proxy prerequisites are installed; no Java, Restic or home setup is required.

- `sudo ownhost-proxy uninstall` stops and disables the service and removes its unit and executables. It leaves pairing, keys and configuration in `/etc/ownhost-proxy`. Running the installer again without arguments restores the relay with the same identity.
- `sudo ownhost-proxy uninstall --purge` also removes those managed configuration files and keys. A subsequent first install generates a **new relay fingerprint** and requires pairing again. Back up the retained directory securely if you need to preserve relay identity. Neither uninstall mode removes firewall rules or the dedicated system account; review and remove obsolete rules manually if needed.

The systemd unit in `/etc/systemd/system/ownhost-proxy.service` runs the relay binary under the unprivileged `ownhost-proxy` account and grants only `CAP_NET_BIND_SERVICE` when a port below `1024` is configured. Root owns the binary, unit and `/etc/ownhost-proxy` files; the account can read but not modify the YAML and keys. Do not hand-edit the managed config or add unit overrides: to replace ports, addresses or keys, back up if needed, purge, then install and pair afresh. A normal update does not change those settings or rotate credentials.
