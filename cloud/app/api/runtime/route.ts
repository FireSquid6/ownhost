import { randomBytes } from 'node:crypto'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { digest, rateLimit, requestIP, token } from '../../../lib/auth'
import { db, required, type Transaction } from '../../../lib/db'
import { accounts, addresses, machines, publications } from '../../../lib/schema'
import { downgradeIfExpired, lockAccount, publish, PublicError, removePublication } from '../../../lib/publications'
import { paid, worldLabel } from '../../../lib/policy'
import { liveAddress } from '../../../lib/routes'

const ed25519WireKey = /^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43}(?: [^\r\n]{1,120})?$/
const sshPublicKey = z.string().trim().regex(ed25519WireKey)
const serverId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/)
  .refine(value => !['constructor', 'prototype', 'toString'].includes(value))
const inputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), publicKey: sshPublicKey, name: z.string().trim().min(1).max(80) }),
  z.object({ action: z.literal('claim'), id: z.uuid(), secret: z.string().regex(/^[\w-]{43}$/) }),
  z.object({ action: z.literal('sync') }),
  z.object({ action: z.literal('publish'), serverId, world: z.string().regex(worldLabel) }),
  z.object({ action: z.literal('unpublish'), serverId }),
  z.object({ action: z.literal('delete-free'), serverId }),
  z.object({ action: z.literal('unlink') }),
])
const pairingTtl = 10 * 60_000

async function start(request: Request, input: { publicKey: string; name: string }) {
  if (!await rateLimit('pairing-ip', requestIP(request.headers), 30, pairingTtl)) {
    throw new PublicError('Too many pairing requests. Try again later.', 429)
  }
  const code = randomBytes(6).toString('hex').toUpperCase()
  const secret = token()
  const [machine] = await db().insert(machines).values({
    name: input.name, publicKey: input.publicKey.split(' ').slice(0, 2).join(' '),
    codeDigest: digest(code), secretDigest: digest(secret), expiresAt: new Date(Date.now() + pairingTtl),
  }).returning({ id: machines.id })
  return { id: machine.id, code, secret }
}

async function claim(id: string, secret: string) {
  const [machine] = await db().select({ account: machines.accountId }).from(machines).where(and(
    eq(machines.id, id), eq(machines.secretDigest, digest(secret)),
    isNull(machines.revokedAt), gt(machines.expiresAt, new Date()),
  ))
  if (!machine) throw new PublicError('Pairing expired or was canceled.', 410)
  if (!machine.account) return { status: 'waiting' }
  const fingerprint = required('OWNHOST_RELAY_FINGERPRINT')
  const port = Number(process.env.OWNHOST_RELAY_PORT ?? 2222)
  if (!/^SHA256:[A-Za-z0-9+/]{43}$/.test(fingerprint) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid relay configuration')
  }
  return { status: 'linked', machineId: id, host: process.env.OWNHOST_RELAY_HOST ?? 'relay.ownhost.dev', port, fingerprint }
}

async function sync(tx: Transaction, machineId: string, paidUntil: Date | null, now: Date) {
  const routes = await tx.select({
    serverId: publications.serverId, hostname: addresses.hostname, kind: addresses.kind,
  })
    .from(addresses).innerJoin(publications, eq(publications.id, addresses.publicationId))
    .innerJoin(machines, eq(machines.id, publications.machineId))
    .innerJoin(accounts, eq(accounts.id, machines.accountId))
    .where(and(eq(machines.id, machineId), liveAddress(now)))
  return { routes, plan: paid(paidUntil, now) ? 'paid' : 'free' }
}

export async function POST(request: Request) {
  const payload = await request.text()
  if (payload.length > 4096) return Response.json({ error: 'Request too large.' }, { status: 413 })
  try {
    const input = inputSchema.parse(JSON.parse(payload))
    if (input.action === 'start') return Response.json(await start(request, input))
    if (input.action === 'claim') return Response.json(await claim(input.id, input.secret))

    const match = /^Bearer ([\w-]{43})$/.exec(request.headers.get('authorization') ?? '')
    if (!match) throw new PublicError('Machine not linked.', 401)
    const secretDigest = digest(match[1])
    const [machine] = await db().select().from(machines).where(eq(machines.secretDigest, secretDigest))
    if (!machine?.accountId) throw new PublicError('Machine not linked.', 401)
    const accountId = machine.accountId
    const result = await db().transaction(async tx => {
      const now = new Date()
      const account = await downgradeIfExpired(tx, await lockAccount(tx, accountId), now)
      const [linked] = await tx.select().from(machines).where(eq(machines.id, machine.id))
      if (!linked || linked.revokedAt) throw new PublicError('Machine not linked.', 401)
      if (input.action === 'unlink') {
        await tx.update(machines).set({ revokedAt: now }).where(eq(machines.id, machine.id))
        return { routes: [], plan: paid(account.paidUntil, now) ? 'paid' : 'free' }
      }
      if (account.suspendedAt && input.action !== 'sync') throw new PublicError('Account suspended.', 403)
      if (input.action === 'publish') await publish(tx, account, linked, input, now)
      if (input.action === 'unpublish' || input.action === 'delete-free') {
        await removePublication(tx, account, linked, input, now)
      }
      return sync(tx, machine.id, account.paidUntil, now)
    })
    return Response.json(result)
  } catch (error) {
    if (error instanceof PublicError) return Response.json({ error: error.message }, { status: error.status })
    if (error instanceof SyntaxError || error instanceof z.ZodError) {
      return Response.json({ error: 'Invalid runtime request.' }, { status: 400 })
    }
    console.error('Runtime API request failed')
    return Response.json({ error: 'Hosted service unavailable.' }, { status: 503 })
  }
}
