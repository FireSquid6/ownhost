import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { bearerMatches } from '../../../lib/auth'
import { db } from '../../../lib/db'
import { accounts, addresses, routeUsage } from '../../../lib/schema'

const inputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('account'), accountId: z.uuid(), suspended: z.boolean() }),
  z.object({ action: z.literal('hostname'), hostname: z.string().max(253), suspended: z.boolean() }),
  z.object({ action: z.literal('reset-cooldown'), accountId: z.uuid() }),
])

export async function POST(request: Request) {
  if (!bearerMatches(request, 'OWNHOST_OPERATOR_TOKEN')) return new Response(null, { status: 401 })
  const result = inputSchema.safeParse(await request.json().catch(() => null))
  if (!result.success) return new Response(null, { status: 400 })
  const input = result.data
  const now = new Date()
  if (input.action === 'hostname') {
    const [row] = await db().update(addresses).set({ suspendedAt: input.suspended ? now : null })
      .where(eq(addresses.hostname, input.hostname)).returning({ hostname: addresses.hostname })
    return new Response(null, { status: row ? 204 : 404 })
  }
  const changes = input.action === 'account' ? { suspendedAt: input.suspended ? now : null } : { freeChangedAt: null }
  const [row] = await db().update(accounts).set(changes).where(eq(accounts.id, input.accountId))
    .returning({ id: accounts.id })
  return new Response(null, { status: row ? 204 : 404 })
}

export async function GET(request: Request) {
  if (!bearerMatches(request, 'OWNHOST_OPERATOR_TOKEN')) return new Response(null, { status: 401 })
  const hostname = new URL(request.url).searchParams.get('hostname')
  if (!hostname) return new Response(null, { status: 400 })
  const [usage] = await db().select().from(routeUsage).where(eq(routeUsage.hostname, hostname))
  if (!usage) return new Response(null, { status: 404 })
  return Response.json({ hostname, receivedBytes: String(usage.receivedBytes), sentBytes: String(usage.sentBytes),
    connections: String(usage.connections) }, { headers: { 'Cache-Control': 'no-store' } })
}
