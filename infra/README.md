# Managed relay runbook: Fly.io Ashburn (`iad`)

One Fly Machine runs `packages/proxy/managed.ts` with a dedicated IPv4 and a small volume. It listens on TCP `25565` (Minecraft Java) and `2222` (Ownhost's authenticated reverse tunnel, **not** a shell). Configuration is in [`fly.relay.toml`](../fly.relay.toml). Run all commands from the repository root.

**Run exactly one Machine.** Each home runtime holds one tunnel to one Machine, so players sent to a second Machine could not reach it. Always deploy with `--ha=false`. Deploys, restarts and host failures disconnect players; runtimes reconnect on their own.

## First deploy

1. Generate the relay's permanent identity somewhere private and outside the repository. Back it up securely: linked runtimes pin this key and refuse to connect if it changes.

   ```sh
   ssh-keygen -q -t ed25519 -N '' -C ownhost-relay -f relay-host
   ssh-keygen -l -E sha256 -f relay-host.pub
   ```

   Set the `SHA256:…` field as `OWNHOST_RELAY_FINGERPRINT` on the **website** app.
2. Create the app, its address and its secrets. `OWNHOST_RELAY_TOKEN` must match the website's value. Raw TCP needs a dedicated IPv4, which is billed monthly.

   ```sh
   fly apps create ownhost-relay
   fly ips allocate-v4 -a ownhost-relay
   fly secrets set --stage -a ownhost-relay OWNHOST_RELAY_HOST_KEY_PEM="$(cat relay-host)"
   fly secrets import --stage -a ownhost-relay < FILE_WITH_OWNHOST_RELAY_TOKEN
   ```

3. Point these A records at the dedicated IPv4: `relay.ownhost.dev`, `*.free.ownhost.dev` and `*.ownhost.dev`. DNS can stay at its current provider. Keep the apex, and any other website names, on the website app. An explicit record such as `user.ownhost.dev` stops the wildcard from covering names beneath it.
4. Deploy. This creates the volume the first time.

   ```sh
   fly deploy --config fly.relay.toml --ha=false
   fly status -a ownhost-relay
   fly logs -a ownhost-relay
   ssh-keyscan -p 2222 relay.ownhost.dev | ssh-keygen -l -E sha256 -f -
   ```

Check that there is one Machine, both health checks pass, the logs show no routing refresh warnings, and the scanned fingerprint matches step 1. Then link a test runtime and join a published world by hostname. An open port alone does not prove routing works.

## Operations

- **Rollback:** find the earlier image with `fly releases --image -a ownhost-relay` and deploy it with `fly deploy --config fly.relay.toml --ha=false --image IMAGE`.
- **Token rotation:** update `OWNHOST_RELAY_TOKEN` on both apps. Syncing pauses until they match, while cached routes keep working.
- **Lost host or volume:** the volume holds only the route cache and one pending usage sample. With the website up, destroy the failed Machine and deploy again; a new volume is created and routes are fetched on the first poll. The host key comes from the secret.
- **Emergency stop:** `fly machine stop MACHINE_ID -a ownhost-relay` closes all managed connections. Autostart is off, so start it again manually.
- **Capacity:** the Machine has one shared CPU. Watch CPU throttling and egress in the Fly dashboard, and load-test before opening signup.

`infra/aws/` contains the retired EC2 design for reference.
