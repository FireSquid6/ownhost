import { bigint, boolean, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'

const instant = (name: string) => timestamp(name, { withTimezone: true })

export const accounts = pgTable('accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  handle: text('handle').unique(),
  stripeCustomer: text('stripe_customer').unique(),
  stripeSubscription: text('stripe_subscription').unique(),
  stripeCheckout: text('stripe_checkout'),
  paidThrough: instant('paid_through'),
  paidUntil: instant('paid_until'),
  freeServer: uuid('free_server'),
  downgradeServer: uuid('downgrade_server'),
  freeChangedAt: instant('free_changed_at'),
  suspendedAt: instant('suspended_at'),
})

export const loginLinks = pgTable('login_links', {
  digest: text('digest').primaryKey(),
  email: text('email').notNull(),
  expiresAt: instant('expires_at').notNull(),
})

export const sessions = pgTable('sessions', {
  digest: text('digest').primaryKey(),
  accountId: uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  expiresAt: instant('expires_at').notNull(),
})

export const rateBuckets = pgTable('rate_buckets', {
  key: text('key').primaryKey(),
  expiresAt: instant('expires_at').notNull(),
  count: bigint('count', { mode: 'number' }).notNull(),
})

export const machines = pgTable('machines', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id').references(() => accounts.id),
  publicKey: text('public_key').notNull(),
  name: text('name').notNull(),
  secretDigest: text('secret_digest').notNull().unique(),
  codeDigest: text('code_digest').unique(),
  expiresAt: instant('expires_at').notNull(),
  revokedAt: instant('revoked_at'),
})

export const publications = pgTable('publications', {
  id: uuid('id').primaryKey().defaultRandom(),
  machineId: uuid('machine_id').notNull().references(() => machines.id),
  serverId: text('server_id').notNull(),
  publishedAt: instant('published_at'),
  suspendedAt: instant('suspended_at'),
}, table => [uniqueIndex('machine_server').on(table.machineId, table.serverId)])

export const addresses = pgTable('addresses', {
  hostname: text('hostname').primaryKey(),
  publicationId: uuid('publication_id').notNull().references(() => publications.id),
  kind: text('kind', { enum: ['free', 'paid'] }).notNull(),
  onlyOnFree: boolean('only_on_free').notNull().default(false),
  retiredAt: instant('retired_at'),
  suspendedAt: instant('suspended_at'),
})

export const usageSamples = pgTable('usage_samples', {
  id: text('id').primaryKey(),
  receivedAt: instant('received_at').notNull().defaultNow(),
})

export const routeUsage = pgTable('route_usage', {
  hostname: text('hostname').primaryKey().references(() => addresses.hostname),
  receivedBytes: bigint('received_bytes', { mode: 'bigint' }).notNull(),
  sentBytes: bigint('sent_bytes', { mode: 'bigint' }).notNull(),
  connections: bigint('connections', { mode: 'bigint' }).notNull(),
})
