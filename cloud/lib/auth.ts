import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { and, eq, gt, sql } from 'drizzle-orm'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { Resend } from 'resend'
import { db, required } from './db'
import { accounts, loginLinks, rateBuckets, sessions } from './schema'

export const day = 86_400_000
const signInTtl = 15 * 60_000
const cookieName = '__Host-ownhost'
const cookieOptions = { secure: true, httpOnly: true, sameSite: 'lax', path: '/' } as const
export const token = () => randomBytes(32).toString('base64url')
export const digest = (value: string) => createHash('sha256').update(value).digest('hex')
export const origin = () => process.env.OWNHOST_CLOUD_URL ?? 'https://ownhost.dev'

export function bearerMatches(request: Request, variable: string) {
  const supplied = request.headers.get('authorization') ?? ''
  const expected = `Bearer ${required(variable)}`
  return timingSafeEqual(Buffer.from(digest(supplied)), Buffer.from(digest(expected)))
}

export async function rateLimit(bucket: string, value: string, limit: number, period: number) {
  const currentWindow = Math.floor(Date.now() / period)
  const key = createHmac('sha256', required('OWNHOST_RATE_SECRET'))
    .update(`${bucket}:${currentWindow}:${value}`).digest('hex')
  const [row] = await db().insert(rateBuckets)
    .values({ key, count: 1, expiresAt: new Date((currentWindow + 1) * period) })
    .onConflictDoUpdate({ target: rateBuckets.key, set: { count: sql`${rateBuckets.count} + 1` } })
    .returning({ count: rateBuckets.count })
  return row.count <= limit
}

// Fly Proxy sets Fly-Client-IP itself, so clients cannot spoof it.
export function requestIP(requestHeaders: Headers) {
  const ip = requestHeaders.get('fly-client-ip')?.trim()
  if (!ip) return 'local'
  if (!ip.includes(':') || ip.includes('.')) return ip
  // One IPv6 subscriber controls at least a /64, so limit the prefix rather than the address.
  const [head, tail] = ip.split('::').map(part => part.split(':').filter(Boolean))
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head
  return `${groups.slice(0, 4).join(':')}::/64`
}

export async function sendLogin(email: string) {
  const requestHeaders = await headers()
  if (!await rateLimit('email-ip', requestIP(requestHeaders), 12, signInTtl)) return
  if (!await rateLimit('email', email, 3, signInTtl)) return

  const secret = token()
  const expiresAt = new Date(Date.now() + signInTtl)
  await db().insert(loginLinks).values({ digest: digest(secret), email, expiresAt })
  const login = new URL('/sign-in/confirm', origin())
  login.hash = secret
  const resend = new Resend(required('RESEND_API_KEY'))
  const { error } = await resend.emails.send({
    from: required('OWNHOST_EMAIL_FROM'), to: email, subject: 'Sign in to Ownhost',
    text: `Open ${login} and confirm sign-in. This single-use link expires in 15 minutes.`,
  })
  if (error) throw new Error('Sign-in email delivery failed')
}

export async function consumeLogin(secret: string) {
  if (!/^[\w-]{43}$/.test(secret)) return false
  const now = new Date()
  const session = token()
  const expiresAt = new Date(now.getTime() + 30 * day)
  const success = await db().transaction(async tx => {
    const [link] = await tx.delete(loginLinks).where(and(
      eq(loginLinks.digest, digest(secret)), gt(loginLinks.expiresAt, now),
    )).returning({ email: loginLinks.email })
    if (!link) return false
    const [account] = await tx.insert(accounts).values({ email: link.email })
      .onConflictDoUpdate({ target: accounts.email, set: { email: link.email } })
      .returning({ id: accounts.id })
    await tx.insert(sessions).values({ digest: digest(session), accountId: account.id, expiresAt })
    return true
  })
  if (success) (await cookies()).set(cookieName, session, { ...cookieOptions, expires: expiresAt })
  return success
}

export async function currentAccount() {
  const session = (await cookies()).get(cookieName)?.value
  if (!session) return
  const [row] = await db().select({ account: accounts }).from(sessions)
    .innerJoin(accounts, eq(sessions.accountId, accounts.id))
    .where(and(eq(sessions.digest, digest(session)), gt(sessions.expiresAt, new Date())))
  return row?.account
}

export async function requireAccount() {
  const account = await currentAccount()
  if (!account) redirect('/sign-in')
  return account
}

export async function endSession() {
  const store = await cookies()
  const session = store.get(cookieName)?.value
  if (session) await db().delete(sessions).where(eq(sessions.digest, digest(session)))
  store.set(cookieName, '', { ...cookieOptions, maxAge: 0 })
}
