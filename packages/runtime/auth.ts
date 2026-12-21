import type { Database } from 'bun:sqlite'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { AuthError, authStore } from './auth-store'
import type { Auth, Principal } from './contracts'

const inviteLifetime = 15 * 60 * 1000
const browserIdle = 30 * 24 * 60 * 60 * 1000
const inviteAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email())
const idSchema = z.uuid()
// Unknown accounts still incur the same Argon2id verification cost.
const dummyHash = '$argon2id$v=19$m=65536,t=2,p=1$' +
  '/iGuQzQwR4NnB27OwFn3+s6qD2gYCCTJ3of399YsZL0$LUGDQIVXt+g8ahwmK61vHzcJA5laTuDgilW4sHQERRI'

function digest(secret: string) {
  return createHash('sha256').update(secret).digest('hex')
}

function emailAddress(input: unknown) {
  const result = emailSchema.safeParse(input)
  if (!result.success) throw new AuthError('Invalid email address')
  return result.data
}

function passwordInput(input: unknown) {
  if (typeof input !== 'string' || !input.length || Buffer.byteLength(input) > 1024) {
    throw new AuthError('Password must be between 1 and 1024 bytes')
  }
  return input
}

function recordId(input: unknown) {
  const result = idSchema.safeParse(input)
  if (!result.success) throw new AuthError('Invalid ID')
  return result.data
}

function keyName(input: unknown) {
  if (typeof input !== 'string') throw new AuthError('API key name is required')
  const name = input.trim()
  if (!name || name.length > 100 || /[\p{Cc}\p{Cf}]/u.test(name)) {
    throw new AuthError('Invalid API key name')
  }
  return name
}

export function auth(db: Database): Auth {
  const store = authStore(db)

  function issueCredential(userId: string, kind: 'key' | 'browser' | 'cli', name: string, now: number) {
    const token = randomBytes(32).toString('base64url')
    store.addCredential({
      id: randomUUID(), userId, kind, name, hash: digest(token), createdAt: now, lastSeen: now,
    })
    return { token }
  }

  function signIn(userId: string, browser: boolean, now: number) {
    store.pruneSessions(now - browserIdle)
    return browser
      ? issueCredential(userId, 'browser', 'Browser', now)
      : issueCredential(userId, 'cli', 'CLI', now)
  }

  function revokeSession(user: Principal | null, input: unknown) {
    const id = input === 'current' ? user?.sessionId : recordId(input)
    if (!id || !store.revoke(id, false)) throw new AuthError('Session not found')
  }

  return {
    async first(email, password) {
      const address = emailAddress(email)
      const passwordHash = await Bun.password.hash(passwordInput(password), 'argon2id')
      store.atomic(() => {
        if (store.firstUser()) throw new AuthError('Administrator already initialized')
        store.addAccount(randomUUID(), address, passwordHash)
      })
    },
    async login(email, password, browser, code) {
      const address = emailSchema.safeParse(email)
      if (!address.success) throw new AuthError('Invalid credentials')
      const secret = passwordInput(password)
      if (code !== undefined) {
        if (typeof code !== 'string' || !/^[A-Z2-7]{10}$/.test(code)) {
          throw new AuthError('Invalid or expired join code')
        }
        const codeHash = digest(code)
        const passwordHash = await Bun.password.hash(secret, 'argon2id')
        return store.atomic(() => {
          const now = Date.now()
          if (!store.consumeInvite(codeHash, now)) throw new AuthError('Invalid or expired join code')
          if (store.accountByEmail(address.data)) throw new AuthError('Email address already registered')
          const id = randomUUID()
          store.addAccount(id, address.data, passwordHash)
          return signIn(id, browser, now)
        })
      }

      const account = store.accountByEmail(address.data)
      const valid = await Bun.password.verify(secret, account?.passwordHash ?? dummyHash)
      if (!account || !valid) throw new AuthError('Invalid credentials')
      return store.atomic(() => {
        // Do not mint a session after a concurrent password reset or deletion.
        const current = store.accountByEmail(address.data)
        if (current?.id !== account.id || current.passwordHash !== account.passwordHash) {
          throw new AuthError('Invalid credentials')
        }
        return signIn(account.id, browser, Date.now())
      })
    },
    verify(token) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined
      const now = Date.now()
      return store.credential(digest(token), now, now - browserIdle)
    },
    async call(user, action, args) {
      const reset = action === 'users.reset' ? {
        id: recordId(args.id), hash: await Bun.password.hash(passwordInput(args.password), 'argon2id'),
      } : undefined
      return store.atomic(() => {
        const now = Date.now()
        const cutoff = now - browserIdle
        if (user !== null && !store.isActive(user.id, user.sessionId, cutoff)) {
          throw new AuthError('Authentication required')
        }
        if (reset) {
          if (!store.resetPassword(reset.id, reset.hash)) throw new AuthError('User not found')
          return
        }
        switch (action) {
          case 'users.list': return store.accounts()
          case 'users.invite': {
            const code = Array.from(randomBytes(10), byte => inviteAlphabet[byte & 31]).join('')
            const expiresAt = now + inviteLifetime
            store.issueInvite(digest(code), expiresAt, now)
            return { code, expiresAt }
          }
          case 'users.delete': {
            if (args.yes !== true) throw new AuthError('User deletion requires confirmation')
            if (!store.deleteAccount(recordId(args.id))) throw new AuthError('User not found')
            return
          }
          case 'sessions.list': return store.listCredentials(false, cutoff)
          case 'sessions.revoke': return revokeSession(user, args.id)
          case 'tokens.list': return store.listCredentials(true, cutoff)
          case 'tokens.create': {
            // Local OS recovery has no account; bind its keys to the oldest remaining administrator.
            const owner = user ?? store.firstUser()
            if (!owner) throw new AuthError('No administrator account')
            return issueCredential(owner.id, 'key', keyName(args.name), now)
          }
          case 'tokens.revoke': {
            if (!store.revoke(recordId(args.id), true)) throw new AuthError('API key not found')
            return
          }
          default: throw new AuthError('Unknown auth action')
        }
      })
    },
  }
}
