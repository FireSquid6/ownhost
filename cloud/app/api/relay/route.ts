import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { bearerMatches } from '../../../lib/auth'
import { db } from '../../../lib/db'
import { accounts, addresses, machines, publications, routeUsage, usageSamples } from '../../../lib/schema'
import { linkedMachine, liveAddress } from '../../../lib/routes'
import { reconcileDowngrades } from '../../../lib/publications'

export const dynamic = 'force-dynamic'
const counter = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const usageSchema = z.object({ sampleId: z.uuid(), usage: z.array(z.object({
  hostname: z.string().max(253).regex(/^[a-z0-9.-]+\.ownhost\.dev$/),
  receivedBytes: counter, sentBytes: counter, connections: counter,
})).min(1).max(15_000) })

export async function GET(request: Request) {
  if (!bearerMatches(request, 'OWNHOST_RELAY_TOKEN')) return new Response(null, { status: 401 })
  const now = new Date()
  await reconcileDowngrades(now)
  const snapshot = await db().transaction(async tx => ({
    machines: await tx.select({ id: machines.id, publicKey: machines.publicKey }).from(machines)
      .innerJoin(accounts, eq(accounts.id, machines.accountId))
      .where(and(linkedMachine, isNull(accounts.suspendedAt))),
    routes: await tx.select({ hostname: addresses.hostname, machineId: publications.machineId }).from(addresses)
      .innerJoin(publications, eq(publications.id, addresses.publicationId))
      .innerJoin(machines, eq(machines.id, publications.machineId))
      .innerJoin(accounts, eq(accounts.id, machines.accountId)).where(liveAddress(now)),
  }), { isolationLevel: 'repeatable read', accessMode: 'read only' })
  return Response.json(snapshot, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  if (!bearerMatches(request, 'OWNHOST_RELAY_TOKEN')) return new Response(null, { status: 401 })
  const payload = await request.json().catch(() => null)
  const parsed = usageSchema.safeParse(payload)
  if (!parsed.success) return new Response(null, { status: 400 })
  const { sampleId, usage } = parsed.data
  if (new Set(usage.map(row => row.hostname)).size !== usage.length) return new Response(null, { status: 400 })

  await db().transaction(async tx => {
    const [sample] = await tx.insert(usageSamples).values({ id: sampleId }).onConflictDoNothing().returning()
    if (!sample) return
    const known = await tx.select({ hostname: addresses.hostname }).from(addresses)
      .where(inArray(addresses.hostname, usage.map(row => row.hostname)))
    const names = new Set(known.map(row => row.hostname))
    const rows = usage.filter(row => names.has(row.hostname)).map(row => ({ hostname: row.hostname,
      sentBytes: BigInt(row.sentBytes), receivedBytes: BigInt(row.receivedBytes), connections: BigInt(row.connections) }))
    if (!rows.length) return
    for (let start = 0; start < rows.length; start += 1000) {
      await tx.insert(routeUsage).values(rows.slice(start, start + 1000)).onConflictDoUpdate({
        target: routeUsage.hostname,
        set: { sentBytes: sql`${routeUsage.sentBytes} + excluded.sent_bytes`,
          receivedBytes: sql`${routeUsage.receivedBytes} + excluded.received_bytes`,
          connections: sql`${routeUsage.connections} + excluded.connections` },
      })
    }
  })
  return new Response(null, { status: 204 })
}
