import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { auth } from './auth'

const email = 'admin@example.test'
const password = 'fixture password only'
const epoch = Date.UTC(2026, 0, 1)
const day = 24 * 60 * 60 * 1000
let db: Database

beforeEach(() => {
  setSystemTime(epoch)
  db = new Database(':memory:')
})

afterEach(() => {
  db.close()
  setSystemTime()
})

async function initialized() {
  const api = auth(db)
  await api.first(email, password)
  return api
}

async function invite(api: ReturnType<typeof auth>) {
  return await api.call(null, 'users.invite', {}) as { code: string; expiresAt: number }
}

function hash(secret: string) {
  return createHash('sha256').update(secret).digest('hex')
}

test('bootstrap persists Argon2id and sessions without taking over user_version', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ownhost-auth-'))
  const path = join(root, 'state.sqlite')
  try {
    const writer = new Database(path)
    let token: string
    try {
      writer.run('PRAGMA user_version = 23')
      const api = auth(writer)
      await api.first(' ADMIN@example.test ', password)
      const query = writer.query<{ password_hash: string }, []>('SELECT password_hash FROM auth_users')
      const row = query.get()!
      expect(row.password_hash).toStartWith('$argon2id$')
      expect(await Bun.password.verify(password, row.password_hash)).toBe(true)
      await expect(api.first('other@example.test', 'overwrite attempt'))
        .rejects.toThrow('already initialized')
      token = (await api.login('Admin@example.test', password, false)).token
    } finally {
      writer.close()
    }

    const reader = new Database(path)
    try {
      const api = auth(reader)
      const principal = api.verify(token)!
      expect(principal).toMatchObject({ email })
      expect(await api.call(null, 'users.list', {})).toEqual([{ id: principal.id, email }])
      expect(reader.query('PRAGMA user_version').get()).toEqual({ user_version: 23 })
      expect(reader.query('SELECT version FROM auth_migrations').all()).toEqual([{ version: 1 }])
      expect(reader.query('SELECT hash FROM auth_credentials').get()).toEqual({ hash: hash(token) })
    } finally {
      reader.close()
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('expired and malformed invites fail; a duplicate email does not consume a live invite', async () => {
  const api = await initialized()
  const expired = await invite(api)
  expect(expired.code).toMatch(/^[A-Z2-7]{10}$/)
  expect(expired.expiresAt).toBe(epoch + 15 * 60 * 1000)
  expect(db.query('SELECT hash FROM auth_invites').get()).toEqual({ hash: hash(expired.code) })
  setSystemTime(expired.expiresAt)
  await expect(api.login('second@example.test', password, true, expired.code)).rejects.toThrow('expired')
  await expect(api.login('second@example.test', password, true, '')).rejects.toThrow('join code')
  await expect(api.login('second@example.test', password, true)).rejects.toThrow('Invalid credentials')

  const { code } = await invite(api)
  await expect(api.login('ADMIN@example.test', password, true, code))
    .rejects.toThrow('already registered')
  const second = await api.login('second@example.test', password, true, code)
  const principal = api.verify(second.token)!
  expect(principal.email).toBe('second@example.test')
  expect(await api.call(principal, 'users.list', {})).toHaveLength(2)
})

test('only one concurrent registration can consume the same join code', async () => {
  const api = await initialized()
  const { code } = await invite(api)
  const results = await Promise.allSettled([
    api.login('second@example.test', password, true, code),
    api.login('third@example.test', password, false, code),
  ])
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
  expect(await api.call(null, 'users.list', {})).toHaveLength(2)
  expect(db.query('SELECT hash FROM auth_invites').all()).toEqual([])
})

test('browser inactivity expires at 30 days and active use slides expiry; CLI survives', async () => {
  const api = await initialized()
  const idle = await api.login(email, password, true)
  const active = await api.login(email, password, true)
  const cli = await api.login(email, password, false)
  setSystemTime(epoch + 29 * day)
  expect(api.verify(active.token)).toBeDefined()
  setSystemTime(epoch + 30 * day)
  expect(api.verify(idle.token)).toBeUndefined()
  expect(await api.call(null, 'sessions.list', {})).toHaveLength(2)
  setSystemTime(epoch + 59 * day)
  expect(api.verify(active.token)).toBeUndefined()
  expect(api.verify(cli.token)).toBeDefined()
})

test('revoke a specific session or log out, then reset through trusted local access', async () => {
  const api = await initialized()
  const browser = await api.login(email, password, true)
  const cli = await api.login(email, password, false)
  const another = await api.login(email, password, false)
  const user = api.verify(browser.token)!
  const cliPrincipal = api.verify(cli.token)!

  await api.call(user, 'sessions.revoke', { id: cliPrincipal.sessionId })
  expect(api.verify(cli.token)).toBeUndefined()
  await expect(api.call(cliPrincipal, 'users.list', {})).rejects.toThrow('Authentication required')
  await api.call(user, 'sessions.revoke', { id: 'current' })
  expect(api.verify(browser.token)).toBeUndefined()
  expect(api.verify(another.token)).toBeDefined()

  await api.call(null, 'users.reset', { id: user.id, password: 'recovery fixture' })
  expect(api.verify(another.token)).toBeUndefined()
  await expect(api.login(email, password, false)).rejects.toThrow('Invalid credentials')
  const recovered = await api.login(email, 'recovery fixture', false)
  expect(api.verify(recovered.token)).toMatchObject({ id: user.id })
})

test('named keys are account-bound, stored only as hashes, and individually revocable', async () => {
  const api = await initialized()
  const { code } = await invite(api)
  const second = await api.login('second@example.test', password, false, code)
  const owner = api.verify(second.token)!
  const key = await api.call(owner, 'tokens.create', { name: ' deploy ' }) as { token: string }
  const other = await api.call(null, 'tokens.create', { name: 'local automation' }) as { token: string }
  const principal = api.verify(key.token)!
  expect(principal).toMatchObject({ id: owner.id, email: owner.email })
  expect(api.verify(other.token)).toMatchObject({ email })
  expect(api.verify(key.token.slice(1))).toBeUndefined()
  const savedKey = db.query("SELECT hash FROM auth_credentials WHERE name = 'deploy'").get()
  expect(savedKey).toEqual({ hash: hash(key.token) })
  expect(await api.call(principal, 'tokens.list', {})).toContainEqual({
    id: principal.sessionId, name: 'deploy', email: owner.email, createdAt: epoch,
  })
  expect(await api.call(null, 'sessions.list', {})).toHaveLength(1)
  await expect(api.call(principal, 'sessions.revoke', { id: 'current' }))
    .rejects.toThrow('Session not found')
  await api.call(null, 'users.reset', { id: owner.id, password: 'another fixture password' })
  expect(api.verify(key.token)).toEqual(principal)
  await api.call(null, 'tokens.revoke', { id: principal.sessionId })
  expect(api.verify(key.token)).toBeUndefined()
  expect(api.verify(other.token)).toBeDefined()
})

test('confirmed deletion removes credentials and preserves the last administrator', async () => {
  const api = await initialized()
  const first = await api.login(email, password, false)
  const firstUser = api.verify(first.token)!
  await expect(api.call(null, 'users.delete', { id: firstUser.id, yes: true }))
    .rejects.toThrow('last administrator')

  const { code } = await invite(api)
  const second = await api.login('second@example.test', password, true, code)
  const secondUser = api.verify(second.token)!
  const key = await api.call(secondUser, 'tokens.create', { name: 'fixture' }) as { token: string }
  await expect(api.call(firstUser, 'users.delete', { id: secondUser.id, yes: 'true' }))
    .rejects.toThrow('confirmation')
  await api.call(firstUser, 'users.delete', { id: secondUser.id, yes: true })
  expect(api.verify(second.token)).toBeUndefined()
  expect(api.verify(key.token)).toBeUndefined()
  expect(await api.call(null, 'tokens.list', {})).toEqual([])
  expect(api.verify(first.token)).toEqual(firstUser)
})
