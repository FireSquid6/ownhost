> **Retired.** The managed relay now runs on Fly.io; see [`../README.md`](../README.md). This earlier AWS design is kept for reference only. Its paths predate the move to `infra/aws/`. Do not apply it alongside the Fly relay: it would take over the same DNS names.

# Managed relay runbook — AWS Ohio (`us-east-2`)

One Amazon Linux 2023 EC2 `t3.micro` (standard CPU credits), one Elastic IP, and a separate encrypted gp3 volume for the relay identity, route cache, and usage outbox. The only public listeners are TCP `25565` (Minecraft Java) and `2222` (ownhost's authenticated reverse tunnel, **not** a shell). No EC2 SSH key or inbound port 22; use SSM Session Manager. The cloud API/dashboard and apex stay on Vercel.

## Validate locally (no AWS credentials)

From the repository root:

```sh
rev=$(jq -r '.nodes.nixpkgs.locked.rev' flake.lock)
NIXPKGS_ALLOW_UNFREE=1 nix shell --impure "github:NixOS/nixpkgs/$rev#terraform" -c bash -euc '
  terraform -chdir=infra fmt -check -recursive
  terraform -chdir=infra init -backend=false -input=false
  terraform -chdir=infra validate
  terraform -chdir=infra test
'
```

`init` downloads the locked AWS provider. The only test uses a mocked provider and `command = plan`; nothing is applied. If Nix cannot fetch the Terraform sources or Go modules, use the matching official HashiCorp Terraform release ZIP, fetched with `nix store prefetch-file --expected-hash` using its published SHA-256, and run the same four commands. Do not upgrade the provider as part of routine validation.

## Before provisioning (operator only)

- Use the intended AWS account with billing alerts enabled, and confirm the registrar delegates `ownhost.dev` to the existing **public** Route 53 zone. The name lookup expects exactly one matching public hosted zone in that account. Inventory existing records; if the three relay A records already exist and are correct to take over, import them into their matching `aws_route53_record.relay["<name>"]` addresses before any apply. Do not overwrite unrelated records.
- Choose a private S3 bucket in `us-east-2` in the same account, with Block Public Access, versioning enabled, and SSE-S3. It is operator-managed and not created here. The instance can read object **versions** only under `ownhost-relay/` in that bucket. Keep published versions for rollback. The operator needs a separate deployment identity for Terraform, release publication and Session Manager access.
- Get the recommended Amazon-owned AL2023 standard x86_64 AMI ID, then pin that literal `ami-…` in an operator-local `terraform.tfvars`, alongside `artifact_bucket` (bucket name) and `budget_email` (billing mailbox). Review the AMI before using it; only change the pin intentionally.

  ```sh
  aws ssm get-parameter --region us-east-2 \
    --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 \
    --query 'Parameter.Value' --output text
  ```

- Create `/ownhost/relay/token` as an SSM **Standard SecureString** in `us-east-2` with the default `alias/aws/ssm` key. Enter the same value as `OWNHOST_RELAY_TOKEN` in the Vercel **production** environment. Use an approved secret-entry tool (e.g. console); do not put the value on a command line, in shell history, a session transcript, Terraform inputs/data sources/state, cloud-init, or the artifact. Terraform may store the parameter **name** and IAM scope, never the value. The service reads it with its instance role on each start, and cannot start if the fetch fails. No plaintext token file is written.
- This config has no committed backend. Before provisioning, arrange shared, encrypted, access-controlled Terraform state with locking (e.g. a separately managed S3 backend with `use_lockfile = true`). Keep state and saved plans private; no live credentials in backend files. An authorized operator must review a real plan before any apply. Keep the budget email monitored.

## DNS and the spending alert

All three A records point to the same Elastic IP: `relay.ownhost.dev`, `*.free.ownhost.dev` (e.g. `world.user.free.ownhost.dev`), and `*.ownhost.dev` (e.g. `world.user.ownhost.dev`). Route 53 wildcards are **DNS** wildcards, not TLS wildcard certificates or single-label validators. A wildcard can synthesize an answer for a deeper name when no closer node exists. An explicit record, empty intermediate node, or delegated child zone can change the closest match and block that synthesis; a nearer wildcard takes precedence where applicable. If an explicit `user.ownhost.dev` or `user.free.ownhost.dev` branch is introduced, test names under it and add an explicit A record or a branch wildcard as needed. `relay.ownhost.dev` is explicit so the reverse tunnel endpoint does not depend on synthesis. DNS only gets traffic to the instance; the application authorizes and routes individual Minecraft names.

Leave `ownhost.dev` apex A/AAAA and explicit Vercel-owned names (`www`, etc., if used) on the records Vercel specifies. An otherwise unmatched name under the parent wildcard will point to EC2, not Vercel. After provisioning, verify answers against an authoritative Route 53 nameserver, then a recursive resolver; also verify the apex still serves Vercel.

The monthly **account-wide** USD $20 AWS Budget emails on actual spend passing $10, $16 and $20, and forecast spend passing $20. It is **not a hard cap**; billing/forecasts are delayed, and the stack stays running. Expect EC2, EBS/snapshots, public IPv4 (including idle allocations), Route 53 and outbound data-transfer charges. Verify current Ohio prices and monitor player egress; bursts and unrelated account usage can push spending past $20. Stopping EC2 is a manual emergency measure and does not stop EBS, IP or DNS charges.

## First boot and replacement

Start an SSM session using `terraform output -raw instance_id` from `infra/` (operator AWS CLI with Session Manager plugin, or EC2 console). The standard AL2023 image includes the SSM agent and AWS CLI; confirm the agent is current and online. Wait for `sudo cloud-init status --wait` to complete. Cloud-init installs the unit/launcher, creates the service account and disables OS SSH; it installs neither Bun nor the relay artifact, and does not enable the unit.

1. Obtain `terraform output -raw state_volume_id` from `infra/`. On the instance, map it to its NVMe device using `lsblk -o NAME,TYPE,FSTYPE,SERIAL,MOUNTPOINTS`; the EBS serial is the volume ID without the hyphen. Never assume `/dev/sdf` or a fixed NVMe index. Verify the correct serial and that the device is not mounted. **Only for the newly provisioned blank volume**, verify `sudo wipefs --no-act "$DEVICE"` shows no signatures and run `sudo mkfs.ext4 "$DEVICE"`. Never format an existing or restored volume. Set `DEVICE` to the verified device path first.
2. Run `sudo install -d -m 0755 /var/lib/ownhost-relay`. Use `sudo blkid "$DEVICE"` and `sudoedit /etc/fstab` to add one line, replacing `<uuid>` with its filesystem UUID:

   ```fstab
   UUID=<uuid> /var/lib/ownhost-relay ext4 defaults,nofail,nodev,nosuid,noexec 0 2
   ```

   Run `sudo systemctl daemon-reload`, `sudo mount /var/lib/ownhost-relay` and `findmnt --mountpoint /var/lib/ownhost-relay`. **Only after verifying the mount**, run `sudo chown -R ownhost-relay:ownhost-relay /var/lib/ownhost-relay` (also corrects numeric UID/GID on replacement) and `sudo chmod 0700 /var/lib/ownhost-relay`. The unit refuses to start without the mount.
3. On initial installation only, generate the persistent relay host key on the volume: `sudo -u ownhost-relay ssh-keygen -q -t ed25519 -N '' -f /var/lib/ownhost-relay/relay-host`. Do not overwrite an existing key; on recovery, a missing key means **restore before starting**. Keep the private key owner-only. Obtain the trusted fingerprint from SSM with `sudo ssh-keygen -y -f /var/lib/ownhost-relay/relay-host | ssh-keygen -l -E sha256 -f -`. Set the `SHA256:…` field (not the key or the whole output) in Vercel production `OWNHOST_RELAY_FINGERPRINT` and redeploy. `OWNHOST_RELAY_HOST` and `OWNHOST_RELAY_PORT` are optional overrides; launch defaults are `relay.ownhost.dev` and `2222`. Do not trust a fingerprint collected from an unverified network endpoint.

## Release artifact and service start

Launch workflow: operator publishes from a reviewed, immutable Git commit that includes the managed entry point. Nothing in Terraform uploads or pulls releases automatically. Record the commit, S3 object version ID, archive SHA-256, and Bun version together in release notes. Do not archive a dirty workspace, `.env` files, tokens, keys, `node_modules` or Terraform state. The following example archives only the relay's workspace source and dependency manifests from the commit (review the contents before upload):

```sh
# On the operator workstation, from the repository root.
commit=$(git rev-parse '<reviewed-ref>^{commit}')
key="ownhost-relay/$commit.tar.gz"
git archive --format=tar.gz --output="$commit.tar.gz" "$commit" -- package.json bun.lock packages
tar -tzf "$commit.tar.gz" | grep '^packages/proxy/managed.ts$'
sha256sum "$commit.tar.gz"
aws s3api put-object --region us-east-2 --bucket "$BUCKET" --key "$key" \
  --body "$commit.tar.gz" --server-side-encryption AES256 --query VersionId --output text
```

Require a real version ID, not `null` or `None`. On EC2, via SSM, install a pinned, checksum-verified upstream Linux x64 Bun release as root-owned `0755` at `/usr/local/bin/bun` (use the version tested for that artifact). Set `BUCKET`, `COMMIT` (full commit hash), `VERSION` (object version ID), and `SHA256` (archive digest) from the trusted release notes. Run in bash as the SSM operator, not root; stop at any error.

```sh
set -eu
stage=$(mktemp -d)
mkdir "$stage/source"
aws s3api get-object --region us-east-2 --bucket "$BUCKET" \
  --key "ownhost-relay/$COMMIT.tar.gz" --version-id "$VERSION" "$stage/release.tar.gz" >/dev/null
printf '%s  %s\n' "$SHA256" "$stage/release.tar.gz" | sha256sum -c -
tar -xzf "$stage/release.tar.gz" -C "$stage/source"
test -f "$stage/source/packages/proxy/managed.ts"
(cd "$stage/source" && /usr/local/bin/bun install --production --frozen-lockfile --ignore-scripts)
release="/opt/ownhost/releases/$COMMIT"
sudo install -d -m 0755 /opt/ownhost/releases
test ! -e "$release"
sudo chmod -R a+rX,go-w "$stage/source"
sudo chown -R root:root "$stage/source"
sudo mv -T "$stage/source" "$release"
rm "$stage/release.tar.gz"
rmdir "$stage"
```

Switch to the new release (serialize operator deployments):

```sh
sudo ln -s "$release" /opt/ownhost/current.next
sudo mv -Tf /opt/ownhost/current.next /opt/ownhost/current
sudo systemctl enable ownhost-relay
sudo systemctl restart ownhost-relay
sudo systemctl status ownhost-relay --no-pager
sudo journalctl -u ownhost-relay -n 50 --no-pager
sudo ss -lntp '( sport = :25565 or sport = :2222 or sport = :22 )'
```

Verify both relay ports listen, port 22 does not, and the relay can fetch its Vercel snapshot. From off-instance, check the advertised DNS and both TCP ports; then link a test home runtime and join a published Minecraft Java world by hostname. A TCP connection alone does not validate routing or host-key pinning. SSM HTTPS outages prevent operator access and token retrieval on restart; do not run unrelated or untrusted software on the instance with its role.

For rollback, point `current` back at the prior verified release with the same symlink switch and restart; check compatibility before rolling back state formats. Never restore stale routing state without checking current cloud authorization. For token rotation, update both SecureString and Vercel production, redeploy Vercel, then restart the relay in a maintenance window. Expect a brief sync interruption. Restart preserves the host key but disconnects active sessions.

## Backup and teardown

Take encrypted EBS snapshots of the state volume before replacement or changes to state/key, and on a schedule appropriate to the recovery objective. Stop the relay and flush/unmount the volume for a consistent maintenance snapshot or EC2 replacement; do not force-detach a mounted volume. Restrict snapshot access like the SSH private key. The state volume survives instance replacement and has `prevent_destroy`; a full destroy is intentionally blocked. When changing the AMI or cloud-init, expect instance replacement and downtime; repeat the mount and release setup, **not** volume formatting or key generation. The EBS volume is AZ-bound. For a lost volume, restore a protected snapshot in the relay AZ and recover the files with the service stopped; review the Terraform volume association separately before any deliberate volume replacement. No automatic failover, backups or deployment rollback are configured.
