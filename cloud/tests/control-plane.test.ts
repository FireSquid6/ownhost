import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { and, eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import Stripe from 'stripe'
import { POST as runtime } from '../app/api/runtime/route'
import { GET as snapshot, POST as report } from '../app/api/relay/route'
import { POST as operator } from '../app/api/operator/route'
import { reconcileStripe } from '../lib/billing'
import { db } from '../lib/db'
import { maintain } from '../lib/maintenance'
import { approvePairing } from '../lib/pairing'
import { week } from '../lib/policy'
import { accounts, loginLinks, machines, publications, routeUsage } from '../lib/schema'

type Route = { hostname: string; serverId: string; kind: 'free' | 'paid' }
const publicKey = () => {
  const { publicKey } = generateKeyPairSync('ed25519')
  const raw = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)
  const prefix = Buffer.from('0000000b7373682d6564323535313900000020', 'hex')
  return `ssh-ed25519 ${Buffer.concat([prefix, raw]).toString('base64')}`
}

const request = (path: string, body?: object, secret?: string) => new Request(`https://ownhost.dev/api/${path}`, {
  method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
  headers: secret ? { authorization: `Bearer ${secret}` } : {},
})
const runtimeRequest = (body: object, secret?: string) => runtime(request('runtime', body, secret))
const testUrl = process.env.OWNHOST_TEST_DATABASE_URL

test('managed API over real PostgreSQL: pairing, plans, aliases, isolation, downgrade and metering', { skip: !testUrl }, async () => {
  process.env.DATABASE_URL = testUrl!
  const identity = randomUUID()
  const relayToken = randomUUID()
  const operatorToken = randomUUID()
  process.env.OWNHOST_RATE_SECRET = randomUUID()
  process.env.OWNHOST_RELAY_TOKEN = relayToken
  process.env.OWNHOST_OPERATOR_TOKEN = operatorToken
  process.env.OWNHOST_RELAY_FINGERPRINT = `SHA256:${'a'.repeat(43)}`
  const database = db()
  const [existing] = await database.execute<{ table_name: string }>(sql`
    select table_name from information_schema.tables where table_schema = 'public' limit 1
  `)
  assert(!existing, 'Use an empty, disposable database')
  await migrate(database, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) })

  const [owner, other] = await database.insert(accounts).values([
    { email: `owner-${identity}@example.org` }, { email: `other-${identity}@example.org` },
  ]).returning()
  async function pair(name: string, ownerId: string) {
    const start = await runtimeRequest({ action: 'start', name, publicKey: publicKey() })
    assert.equal(start.status, 200, await start.clone().text())
    const { id, code, secret } = await start.json()
    assert.equal((await runtimeRequest({ action: 'sync' }, secret)).status, 401)
    const claim = () => runtimeRequest({ action: 'claim', id, secret }).then(response => response.json())
    assert.equal((await claim()).status, 'waiting')
    assert(await approvePairing(ownerId, code))
    assert.equal(await approvePairing(ownerId, code), false)
    assert.equal((await claim()).machineId, id)
    return { id: String(id), secret: String(secret) }
  }
  const first = await pair('first', owner.id)
  const second = await pair('second', owner.id)
  const unrelated = await pair('unrelated', other.id)
  const publish = (secret: string, serverId: string) => runtimeRequest({ action: 'publish', serverId, world: serverId }, secret)
  const firstPublish = await publish(first.secret, 'survival')
  assert.equal(firstPublish.status, 200)
  const [free] = (await firstPublish.json()).routes as Route[]
  assert.match(free.hostname, /^[a-z]+-[a-z]+\.free\.ownhost\.dev$/)
  assert.equal((await publish(second.secret, 'creative')).status, 409)
  assert.equal((await runtimeRequest({ action: 'unpublish', serverId: 'survival' }, first.secret)).status, 200)
  assert.equal((await publish(second.secret, 'creative')).status, 409)
  assert.equal((await publish(first.secret, 'survival')).status, 200)
  await database.update(publications).set({ publishedAt: new Date('2020-01-01') })
    .where(and(eq(publications.machineId, first.id), eq(publications.serverId, 'survival')))
  assert.deepEqual((await runtimeRequest({ action: 'sync' }, unrelated.secret).then(value => value.json())).routes, [])

  const customer = 'cus_fixture'
  const subscription = 'sub_fixture'
  const price = 'price_fixture'
  process.env.STRIPE_PRICE_ID = price
  const [ownerBilling] = await database.update(accounts).set({ handle: 'jonathan', stripeCustomer: customer })
    .where(eq(accounts.id, owner.id)).returning()
  assert.equal(ownerBilling.paidUntil, null)
  const event = {
    type: 'invoice.paid', data: { object: { customer, parent: { subscription_details: { subscription } } } },
  } as Stripe.Event
  const periodEnd = 4_102_444_800
  let country = 'CA'
  let cancelAtPeriodEnd = false
  const stripe = new Stripe('sk_test_fixture', { httpClient: Stripe.createFetchHttpClient(async (input) => {
    const url = new URL(input as string)
    if (url.pathname === `/v1/subscriptions/${subscription}`) return Response.json({
      id: subscription, status: 'active', cancel_at_period_end: cancelAtPeriodEnd, cancel_at: null,
      items: { data: [{ price: { id: price } }] },
    })
    assert.equal(url.pathname, '/v1/invoices')
    assert.equal(url.searchParams.get('subscription'), subscription)
    assert.equal(url.searchParams.get('status'), 'paid')
    return Response.json({ data: [{ id: 'in_fixture', customer_address: { country },
      lines: { data: [{ period: { end: periodEnd }, pricing: { price_details: { price } } }] },
    }] })
  }) })
  await reconcileStripe(event, stripe)
  const plan = () => runtimeRequest({ action: 'sync' }, first.secret).then(response => response.json())
  assert.equal((await plan()).plan, 'free')
  country = 'US'
  await reconcileStripe(event, stripe)
  const readOwner = async () => (await database.select().from(accounts).where(eq(accounts.id, owner.id)))[0]
  assert.equal((await readOwner()).paidUntil?.getTime(), periodEnd * 1000 + week)
  cancelAtPeriodEnd = true
  await reconcileStripe(event, stripe)
  assert.equal((await readOwner()).paidUntil?.getTime(), periodEnd * 1000)
  const upgraded = (await publish(first.secret, 'survival').then(value => value.json())).routes as Route[]
  assert.deepEqual(upgraded.map(route => route.hostname).sort(), [free.hostname, 'survival.jonathan.ownhost.dev'].sort())
  assert.equal((await publish(second.secret, 'creative')).status, 200)
  assert.equal((await publish(second.secret, 'survival')).status, 409)
  assert.equal((await snapshot(request('relay'))).status, 401)

  const usage = { sampleId: randomUUID(), usage: [{ hostname: free.hostname, receivedBytes: 10, sentBytes: 12, connections: 1 }] }
  const submit = () => report(request('relay', usage, relayToken))
  assert.equal((await submit()).status, 204)
  assert.equal((await submit()).status, 204)
  const [metered] = await database.select().from(routeUsage).where(eq(routeUsage.hostname, free.hostname))
  assert.equal(metered.sentBytes, 12n)

  assert.equal((await runtimeRequest({ action: 'delete-free', serverId: 'survival' }, first.secret)).status, 200)
  await database.update(accounts).set({ paidUntil: new Date('2000-01-01') }).where(eq(accounts.id, owner.id))
  const relay = () => snapshot(request('relay', undefined, relayToken)).then(response => response.json())
  const freeAfter = (await relay()).routes as { hostname: string; machineId: string }[]
  assert.equal(freeAfter.length, 1)
  assert.equal(freeAfter[0].machineId, first.id)
  assert.notEqual(freeAfter[0].hostname, free.hostname)
  assert.match(freeAfter[0].hostname, /\.free\.ownhost\.dev$/)

  const suspend = { action: 'hostname', hostname: freeAfter[0].hostname, suspended: true }
  assert.equal((await operator(request('operator', suspend, operatorToken))).status, 204)
  assert.deepEqual((await relay()).routes, [])
  assert.equal((await runtimeRequest({ action: 'unlink' }, first.secret)).status, 200)
  assert.equal((await runtimeRequest({ action: 'sync' }, first.secret)).status, 401)
  const remaining = (await relay()).machines as { id: string }[]
  assert(!remaining.some(machine => machine.id === first.id))
  assert.equal((await submit()).status, 204)

  const trial = (email: string, days: number, token: string = operatorToken) =>
    operator(request('operator', { action: 'trial', email, days }, token)).then(response => response.status)
  const readOther = async () => (await database.select().from(accounts).where(eq(accounts.id, other.id)))[0]
  const otherPlan = () => runtimeRequest({ action: 'sync' }, unrelated.secret).then(response => response.json())
  assert.equal(await trial(other.email, 30, 'wrong'), 401)
  assert.equal(await trial(`missing-${identity}@example.org`, 30), 404)
  assert.equal(await trial(owner.email, 30), 409)
  assert.equal(await trial(other.email, 366), 400)
  assert.equal(await trial(other.email, 0), 204)
  assert.equal((await readOther()).paidUntil, null)
  assert.equal(await trial(other.email.toUpperCase(), 30), 204)
  assert.equal((await otherPlan()).plan, 'paid')
  await database.update(accounts).set({ handle: 'tester' }).where(eq(accounts.id, other.id))
  assert.equal((await publish(unrelated.secret, 'alpha')).status, 200)
  const both = (await publish(unrelated.secret, 'beta').then(value => value.json())).routes as Route[]
  assert.deepEqual(both.map(route => route.hostname).sort(), ['alpha.tester.ownhost.dev', 'beta.tester.ownhost.dev'])
  assert.equal(await trial(other.email, 0), 204)
  const ended = await otherPlan()
  assert.equal(ended.plan, 'free')
  assert.deepEqual((ended.routes as Route[]).map(route => [route.serverId, route.kind]), [['alpha', 'free']])

  await database.insert(loginLinks).values([
    { digest: 'expired', email: 'expired@example.org', expiresAt: new Date('2000-01-01') },
    { digest: 'current', email: 'current@example.org', expiresAt: new Date('2100-01-01') },
  ])
  const abandoned = await runtimeRequest({ action: 'start', name: 'abandoned', publicKey: publicKey() })
  const { id: abandonedId } = await abandoned.json()
  await maintain(new Date(Date.now() + 60 * 60_000))
  assert.deepEqual((await database.select().from(loginLinks)).map(link => link.digest), ['current'])
  const kept = (await database.select({ id: machines.id }).from(machines)).map(machine => machine.id)
  assert(!kept.includes(abandonedId))
  assert(kept.includes(second.id))
})
