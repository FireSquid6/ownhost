# Ownhost managed relay

The `cloud/` project serves `https://ownhost.dev` from one Next.js app on Fly.io (Ashburn, `iad`). Astro Starlight builds its static documentation at `/docs/`. Its PostgreSQL database is on Neon. The home runtime links from **Config → Proxy**; local administrators, worlds and bring-your-own VPS operation remain independent of hosted accounts.

The website and the relay are separate Fly apps, so deploying the website does not disconnect players:

| App | Config | Machines |
| --- | --- | --- |
| `ownhost-cloud` | [`fly.toml`](../fly.toml) | Two, for host failure |
| `ownhost-relay` | [`fly.relay.toml`](../fly.relay.toml) | Exactly one; see [`infra/README.md`](../infra/README.md) |

## Configure and release

Run every command from the **repository root**; it is the Docker build context. App names are global on Fly, so change `app` in both files if a name is taken. Use separate apps, Neon projects and keys for staging; a Neon branch of production would copy customer data.

1. Create the app, and a [Neon](https://neon.com) project named `ownhost-cloud` in **AWS US East 1 (N. Virginia)**, the Neon region closest to `iad`. A project's region cannot be changed later.

   ```sh
   fly version upgrade
   fly apps create ownhost-cloud
   ```

   Use the **Launch** plan or higher. The relay polls the website every 10 seconds, so the database never goes idle long enough to scale to zero. At Neon's 0.25 CU minimum that is about 183 CU-hours a month, and the Free plan includes 100. Set a maximum compute size to limit autoscaling cost, and set the restore window (Launch allows up to 7 days).

   In Neon's **Connect** dialog, turn **Connection pooling** off and copy the string (its host has no `-pooler`). Change `sslmode=require` to `sslmode=verify-full` so the driver checks Neon's certificate, and keep `channel_binding=require`. This is `DATABASE_URL`, for both the website and its migrations. The website holds at most five connections per Machine, so it does not need Neon's pooler, and Neon advises against running migrations through it.
2. Set `DATABASE_URL` and the remaining variables from `.env.example` as Fly secrets, using distinct random values for the relay, rate limits and operator. `OWNHOST_CLOUD_URL` and `OWNHOST_EMAIL_FROM` are already in `fly.toml`. Put the values in an owner-only file outside the repository, run `fly secrets import --stage -a ownhost-cloud < FILE`, then delete the file. Create the relay host key first (step 1 in `infra/README.md`) to get `OWNHOST_RELAY_FINGERPRINT`.
3. Verify `ownhost.dev` in Resend, configure the sender, disable click tracking for sign-in links, and provision `abuse@ownhost.dev` as a monitored inbox. The email link intentionally keeps its token in the URL fragment and requires a confirmation click.
4. Optional for a Free-only launch: the site shows Paid as "coming soon" until `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID` and `STRIPE_WEBHOOK_SECRET` are all set. Setting them opens Checkout, so finish this step first, and remove "(coming soon)" from `cloud/docs/src/content/docs/managed-relay.md`. In Stripe, create one $5 USD monthly recurring price, configure Stripe Tax for Texas and any other required registrations, and configure the customer portal for payment management and end-of-period cancellation (no plan changes or trials). Configure Smart Retries and US-only payments: **before enabling live Checkout**, enable the Stripe Radar billing-address country block for non-US addresses and test that a foreign billing address cannot be charged. Checkout requires an address; the signed webhook independently grants entitlements only from paid US invoices. Route exceptions to billing support to investigate/refund, not to manual entitlement grants. Subscribe `/api/stripe` to `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, and `customer.subscription.deleted` with the Stripe SDK's API version. Successful browser redirects do not grant Paid access.
5. Deploy, and confirm there are two Machines. The release command applies committed migrations first, and a failed migration stops the deploy:

   ```sh
   fly deploy
   fly scale count 2 --region iad -a ownhost-cloud
   fly certs add ownhost.dev -a ownhost-cloud
   fly ips list -a ownhost-cloud
   ```

   Point the apex A and AAAA records at the listed addresses and wait for `fly certs check ownhost.dev -a ownhost-cloud` to pass. Then deploy the relay using `infra/README.md`, and release the updated home runtime with the managed-setup dashboard.
6. Before opening signup, do a staging rollout: confirm email sign-in, link and revoke a real runtime, join a real Minecraft Java server using each hostname type, test a website outage and relay restart, block a non-US Stripe checkout, and verify payment, cancellation, and a failed renewal using Stripe test mode. Confirm the marketing page, `/docs/`, and `/docs/install.sh` on the production domain.

## Automatic deploys

Pushing a `vX.Y.Z` tag runs `.github/workflows/release.yml`. After the binaries are published and the website tests pass, it deploys the website, then the relay. Tags with a suffix, such as `v1.0.0-rc.1`, publish binaries but do not deploy.

Each app has a GitHub environment (`fly-cloud`, `fly-relay`) holding its own app-scoped `FLY_API_TOKEN`. `fly-relay` must have a required reviewer, because a relay deploy disconnects players: approve it at a quiet time, or reject it if the relay has not changed.

## Operations

- Free is worldwide; Paid requires US billing. There is no traffic quota or enrollment cap. Check the Fly and Neon bills regularly, since nothing here caps spending. Review all-in costs at $50/month, and revisit capacity around 50 accounts. Include Machines, Neon, the relay's dedicated IPv4, egress and Stripe fees in the cost review. There is no first-release SLA or cross-region failover.
- The relay continues with its last validated routes during a control-plane outage, including after a relay restart. Authenticated updates apply on the next successful poll (about 10 seconds in steady state); removals close active streams. During a control-plane outage they cannot propagate until connectivity returns. For urgent enforcement, stop the relay Machine if the control plane cannot be restored in time.
- The operator API requires `Authorization: Bearer $OWNHOST_OPERATOR_TOKEN`. `POST /api/operator` accepts `{ "action": "hostname", "hostname": "…", "suspended": true }`, `{ "action": "account", "accountId": "…", "suspended": true }`, or `{ "action": "reset-cooldown", "accountId": "…" }`. Use `suspended: false` to restore access. `GET /api/operator?hostname=…` returns aggregate data and connection totals. Do not expose this token in website sessions or tooling shared with customers.
- To let someone test Paid without charging them, have them sign in once, then `POST /api/operator` with `{ "action": "trial", "email": "…", "days": 30 }` (1–365). They get everything Paid includes, without Stripe, until it expires and the normal downgrade to Free runs. Send it again to reset the end date to that many days from now, or use `"days": 0` to end it immediately. It returns 404 if there is no such account and 409 if the account has ever had a Stripe subscription. Trials work while Paid is "coming soon". They skip Checkout, which needs a staging app with Stripe test keys.
- The relay does not log player IPs or gameplay. The hosted app keeps keyed rate-limit counters (no raw IPs in PostgreSQL); keep access to provider request logs restricted and configure raw IP log retention to at most seven days. Route usage is aggregate telemetry, not a billing ledger.
- Expired sign-in links, sessions, rate-limit counters and abandoned pairings are deleted by the website at startup and every 24 hours (`lib/maintenance.ts`). There is no external cron job.
- The website and relay share one provider, so a Fly outage in `iad` can take down both. A Neon outage takes down sign-in, accounts and publishing, but the relay keeps its last validated routes.
- To recover data, restore the Neon branch to a time inside its restore window. This also rolls back accounts, suspensions and Stripe state, so afterwards resend recent Stripe webhook events and check recent suspensions.

## Local checks

Use Node 24 for the website and the repo's Bun for tests. From `cloud/`, run `npm ci` and `npm run dev`. The homepage and `/docs/` are both served on port 3000.

Edit guides under `docs/src/content/docs/`. Run `npm run docs:build` to refresh `/docs/` after editing, or use `npm run docs:dev` for a live Starlight preview. Keep links between guides directory-relative. GitHub Pages builds the same guides with `OWNHOST_DOCS_TARGET=pages npm run docs:build`, which writes to `docs/dist/`. Both versions include `install.sh` and `install-proxy.sh` at the docs root.

To check the project:

```sh
npm run check
npm run build
bun test lib
```

For PostgreSQL integration tests, set `OWNHOST_TEST_DATABASE_URL` to a disposable, **empty** database and run `bun test tests/control-plane.test.ts`. The test applies the committed Drizzle migrations and writes fixtures. Do not point it at production.

To check the production images, run `docker build -f cloud/Dockerfile .` and `docker build -f infra/relay.Dockerfile .` from the repository root.
