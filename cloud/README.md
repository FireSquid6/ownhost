# Ownhost managed relay

A Next.js app on Fly.io (Ashburn, `iad`) serves `https://ownhost.dev`, including the existing Astro docs at `/docs/`. The home runtime links from **Config → Proxy**; local administrators, worlds and bring-your-own VPS operation remain independent of hosted accounts.

The website and the relay are separate Fly apps, so deploying the website does not disconnect players:

| App | Config | Machines |
| --- | --- | --- |
| `ownhost-cloud` | [`fly.toml`](../fly.toml) | Two, for host failure |
| `ownhost-relay` | [`fly.relay.toml`](../fly.relay.toml) | Exactly one; see [`infra/README.md`](../infra/README.md) |

## Configure and release

Run every command from the **repository root**; it is the Docker build context. App names are global on Fly, so change `app` in both files if a name is taken. Use separate apps, databases and keys for staging.

1. Create the app and a Managed Postgres cluster in `iad`, then attach it, which sets the `DATABASE_URL` secret:

   ```sh
   fly version upgrade
   fly apps create ownhost-cloud
   fly mpg create --name ownhost-db --region iad --plan dev-256
   fly mpg attach <CLUSTER_ID> -a ownhost-cloud
   ```

   The Developer plan has one daily backup and no point-in-time restore. Move to Basic or higher before relying on it for paying customers.
2. Set the remaining variables from `.env.example` as Fly secrets, using distinct random values for the relay, rate limits and operator. `OWNHOST_CLOUD_URL` and `OWNHOST_EMAIL_FROM` are already in `fly.toml`. Put the values in an owner-only file outside the repository, run `fly secrets import --stage -a ownhost-cloud < FILE`, then delete the file. Create the relay host key first (step 1 in `infra/README.md`) to get `OWNHOST_RELAY_FINGERPRINT`.
3. Verify `ownhost.dev` in Resend, configure the sender, disable click tracking for sign-in links, and provision `abuse@ownhost.dev` as a monitored inbox. The email link intentionally keeps its token in the URL fragment and requires a confirmation click.
4. In Stripe, create one $5 USD monthly recurring price, configure Stripe Tax for Texas and any other required registrations, and configure the customer portal for payment management and end-of-period cancellation (no plan changes or trials). Configure Smart Retries and US-only payments: **before enabling live Checkout**, enable the Stripe Radar billing-address country block for non-US addresses and test that a foreign billing address cannot be charged. Checkout requires an address; the signed webhook independently grants entitlements only from paid US invoices. Route exceptions to billing support to investigate/refund, not to manual entitlement grants. Subscribe `/api/stripe` to `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, and `customer.subscription.deleted` with the Stripe SDK's API version. Successful browser redirects do not grant Paid access.
5. Deploy, and confirm there are two Machines. The release command applies committed migrations first, and a failed migration stops the deploy:

   ```sh
   fly deploy
   fly scale count 2 --region iad -a ownhost-cloud
   fly certs add ownhost.dev -a ownhost-cloud
   fly ips list -a ownhost-cloud
   ```

   Point the apex A and AAAA records at the listed addresses and wait for `fly certs check ownhost.dev -a ownhost-cloud` to pass. Then deploy the relay using `infra/README.md`, and release the updated home runtime with the managed-setup dashboard.
6. Before opening signup, do a staging rollout: confirm email sign-in, link and revoke a real runtime, join a real Minecraft Java server using each hostname type, test a website outage and relay restart, block a non-US Stripe checkout, and verify payment, cancellation, and a failed renewal using Stripe test mode. Confirm the marketing page, `/docs/`, and `/docs/install.sh` on the production domain.

## Operations

- Free is worldwide; Paid requires US billing. There is no traffic quota or enrollment cap. Check the Fly bill regularly, since nothing here caps spending. Review all-in costs at $50/month, and revisit capacity around 50 accounts. Include Machines, Postgres, the relay's dedicated IPv4, egress and Stripe fees in the cost review. There is no first-release SLA or cross-region failover.
- The relay continues with its last validated routes during a control-plane outage, including after a relay restart. Authenticated updates apply on the next successful poll (about 10 seconds in steady state); removals close active streams. During a control-plane outage they cannot propagate until connectivity returns. For urgent enforcement, stop the relay Machine if the control plane cannot be restored in time.
- The operator API requires `Authorization: Bearer $OWNHOST_OPERATOR_TOKEN`. `POST /api/operator` accepts `{ "action": "hostname", "hostname": "…", "suspended": true }`, `{ "action": "account", "accountId": "…", "suspended": true }`, or `{ "action": "reset-cooldown", "accountId": "…" }`. Use `suspended: false` to restore access. `GET /api/operator?hostname=…` returns aggregate data and connection totals. Do not expose this token in website sessions or tooling shared with customers.
- The relay does not log player IPs or gameplay. The hosted app keeps keyed rate-limit counters (no raw IPs in PostgreSQL); keep access to provider request logs restricted and configure raw IP log retention to at most seven days. Route usage is aggregate telemetry, not a billing ledger.
- Expired sign-in links, sessions, rate-limit counters and abandoned pairings are deleted by the website at startup and every 24 hours (`lib/maintenance.ts`). There is no external cron job.
- The website and relay share one provider, so a Fly outage in `iad` can take down both.

## Local checks

Use Node 24 for the Next build and the repo's Bun for tests. From `cloud/`:

```sh
npm ci
npm run check
npm run build
bun test lib
```

For PostgreSQL integration tests, set `OWNHOST_TEST_DATABASE_URL` to a disposable, **empty** database and run `bun test tests/control-plane.test.ts`. The test applies the committed Drizzle migrations and writes fixtures. Do not point it at production.

To check the production images, run `docker build -f cloud/Dockerfile .` and `docker build -f infra/relay.Dockerfile .` from the repository root.
