import type { Database } from 'bun:sqlite'
import { and, desc, eq, gt, lte, ne, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

const users = sqliteTable('auth_users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
})
const invites = sqliteTable('auth_invites', {
  hash: text('hash').primaryKey(),
  expiresAt: integer('expires_at').notNull(),
})
const credentials = sqliteTable('auth_credentials', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  hash: text('hash').notNull().unique(),
  kind: text('kind', { enum: ['browser', 'cli', 'key'] }).notNull(),
  name: text('name').notNull(),
  createdAt: integer('created_at').notNull(),
  lastSeen: integer('last_seen').notNull(),
})

const migrationVersions = sqliteTable('auth_migrations', { version: integer('version').primaryKey() })
const migrations = [[
  `CREATE TABLE auth_users (
    id TEXT PRIMARY KEY NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL
  )`,
  `CREATE TABLE auth_invites (hash TEXT PRIMARY KEY NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE auth_credentials (
    id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    hash TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK(kind IN ('browser', 'cli', 'key')),
    name TEXT NOT NULL, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL
  )`,
  `CREATE INDEX auth_credentials_user ON auth_credentials(user_id)`,
  `CREATE INDEX auth_credentials_idle ON auth_credentials(kind, last_seen)`,
]]

export class AuthError extends Error {}

function safe<T>(operation: () => T): T {
  try {
    return operation()
  } catch (error) {
    if (error instanceof AuthError) throw error
    // Drizzle errors can include bound parameters, including credential hashes.
    throw new AuthError('Authentication storage unavailable')
  }
}

export function authStore(database: Database) {
  const db = drizzle(database)
  function atomic<T>(operation: () => T): T {
    return safe(() => db.transaction(operation, { behavior: 'immediate' }))
  }

  safe(() => db.run(sql`PRAGMA foreign_keys = ON`))
  atomic(() => {
    db.run(sql`CREATE TABLE IF NOT EXISTS auth_migrations (version INTEGER PRIMARY KEY)`)
    const latest = db.select().from(migrationVersions).orderBy(desc(migrationVersions.version)).get()
    const version = latest?.version ?? 0
    if (version > migrations.length) throw new AuthError('Auth database requires a newer Ownhost version')
    for (const [index, migration] of migrations.entries()) {
      if (index < version) continue
      for (const statement of migration) db.run(sql.raw(statement))
      db.insert(migrationVersions).values({ version: index + 1 }).run()
    }
  })

  const account = { id: users.id, email: users.email }
  const principal = { ...account, sessionId: credentials.id }
  const session = ne(credentials.kind, 'key')
  const key = eq(credentials.kind, 'key')
  const idle = (cutoff: number) => and(eq(credentials.kind, 'browser'), lte(credentials.lastSeen, cutoff))
  const active = (cutoff: number) => or(ne(credentials.kind, 'browser'), gt(credentials.lastSeen, cutoff))

  return {
    atomic,
    firstUser: () => db.select(account).from(users).orderBy(sql`${users}.rowid`).limit(1).get(),
    accounts: () => db.select(account).from(users).orderBy(users.email).all(),
    accountByEmail: (email: string) => safe(() => db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users).where(eq(users.email, email)).get()),
    addAccount: (id: string, email: string, passwordHash: string) => {
      db.insert(users).values({ id, email, passwordHash }).run()
    },
    resetPassword: (id: string, passwordHash: string) => {
      const updated = db.update(users).set({ passwordHash })
        .where(eq(users.id, id)).returning(account).get()
      if (updated) db.delete(credentials).where(and(eq(credentials.userId, id), session)).run()
      return Boolean(updated)
    },
    deleteAccount: (id: string) => {
      const deleted = db.delete(users).where(eq(users.id, id)).returning(account).get()
      if (deleted && !db.select(account).from(users).limit(1).get()) {
        throw new AuthError('Cannot delete the last administrator')
      }
      return Boolean(deleted)
    },
    issueInvite: (hash: string, expiresAt: number, now: number) => {
      db.delete(invites).where(lte(invites.expiresAt, now)).run()
      db.insert(invites).values({ hash, expiresAt }).run()
    },
    consumeInvite: (hash: string, now: number) => Boolean(db.delete(invites)
      .where(and(eq(invites.hash, hash), gt(invites.expiresAt, now)))
      .returning({ hash: invites.hash }).get()),
    addCredential: (credential: typeof credentials.$inferInsert) => {
      db.insert(credentials).values(credential).run()
    },
    pruneSessions: (cutoff: number) => db.delete(credentials).where(idle(cutoff)).run(),
    credential: (hash: string, now: number, cutoff: number) => safe(() => {
      const entry = db.select({ principal, kind: credentials.kind, lastSeen: credentials.lastSeen })
        .from(credentials).innerJoin(users, eq(users.id, credentials.userId))
        .where(and(eq(credentials.hash, hash), active(cutoff))).get()
      if (entry?.kind === 'browser' && entry.lastSeen < now) {
        const touched = db.update(credentials).set({ lastSeen: sql`max(${credentials.lastSeen}, ${now})` })
          .where(and(eq(credentials.id, entry.principal.sessionId), active(cutoff)))
          .returning({ id: credentials.id }).get()
        if (!touched) return undefined
      }
      return entry?.principal
    }),
    isActive: (userId: string, id: string, cutoff: number) => Boolean(db.select({ id: credentials.id })
      .from(credentials)
      .where(and(eq(credentials.id, id), eq(credentials.userId, userId), active(cutoff))).get()),
    listCredentials: (keys: boolean, cutoff: number) => db.select({
      id: credentials.id, name: credentials.name, email: users.email, createdAt: credentials.createdAt,
    }).from(credentials).innerJoin(users, eq(users.id, credentials.userId))
      .where(keys ? key : and(session, active(cutoff)))
      .orderBy(credentials.createdAt, credentials.id).all(),
    revoke: (id: string, keys: boolean) => Boolean(db.delete(credentials)
      .where(and(eq(credentials.id, id), keys ? key : session)).returning({ id: credentials.id }).get()),
  }
}
