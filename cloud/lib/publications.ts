import { randomInt } from 'node:crypto'
import { and, asc, eq, inArray, isNotNull, isNull, lte, ne } from 'drizzle-orm'
import { db, type Transaction } from './db'
import { accounts, addresses, machines, publications } from './schema'
import { nextFreeSlot, paid } from './policy'

export class PublicError extends Error {
  constructor(message: string, readonly status = 409) { super(message) }
}

export type Account = typeof accounts.$inferSelect
type Machine = typeof machines.$inferSelect
// shortcut: finite launch vocabulary, expand it before nearing exhaustion.
const adjectives = `amber agile alpine arctic autumn bold breezy bright brisk calm clever clouded coastal
  coral cosmic crisp curly dawn dusky dusty early eager emerald gentle glacial golden hidden icy indigo
  ivory jade jolly kind lively lofty lunar mellow merry misty mossy noble opal patient peaceful quiet
  rapid rosy royal ruby sandy scarlet serene shady silver snowy solar spry starry sunny swift teal tidy
  timber velvet vibrant vivid wandering warm wild windy`.split(/\s+/)
const nouns = `acorn aspen badger bay beacon birch bluff brook canyon cedar cliff cloud comet cove crane
  creek dolphin dune elm ember falcon fern field finch fir flame forest fox frost gecko glade grove
  harbor hare hawk hazel heron hill island jay juniper kite lake larch lark leaf lynx maple marsh meadow
  moon moss oak orchid otter owl palm peak pebble pine plume pond poplar quartz raven reef ridge ripple
  robin rook rose sage seal shore skylark snow sparrow spruce star stone stream summit swift thistle
  valley violet wave willow wren`.split(/\s+/)

export function publishedBy(accountId: string) {
  return and(eq(machines.accountId, accountId), isNull(machines.revokedAt),
    isNull(publications.suspendedAt), isNotNull(publications.publishedAt))
}

export async function lockAccount(tx: Transaction, accountId: string) {
  const [account] = await tx.select().from(accounts).where(eq(accounts.id, accountId)).for('update')
  if (!account) throw new PublicError('Account not found.', 404)
  return account
}

export async function reserveFreeAddress(tx: Transaction, publicationId: string, onlyOnFree = false) {
  const [existing] = await tx.select().from(addresses).where(and(
    eq(addresses.publicationId, publicationId), eq(addresses.kind, 'free'), isNull(addresses.retiredAt),
  ))
  if (existing) {
    if (!onlyOnFree && existing.onlyOnFree) {
      await tx.update(addresses).set({ onlyOnFree: false }).where(eq(addresses.hostname, existing.hostname))
    }
    return existing.hostname
  }
  const space = adjectives.length * nouns.length
  const start = randomInt(space)
  for (let offset = 0; offset < space; offset++) {
    const index = (start + offset) % space
    const adjective = adjectives[Math.floor(index / nouns.length)]
    const noun = nouns[index % nouns.length]
    const hostname = `${adjective}-${noun}.free.ownhost.dev`
    const [row] = await tx.insert(addresses).values({ hostname, publicationId, kind: 'free', onlyOnFree })
      .onConflictDoNothing().returning({ hostname: addresses.hostname })
    if (row) return row.hostname
  }
  throw new Error('Unable to allocate an unused Free hostname')
}

async function paidAddress(tx: Transaction, publicationId: string, hostname: string, now: Date) {
  const [row] = await tx.insert(addresses).values({ hostname, publicationId, kind: 'paid' })
    .onConflictDoUpdate({ target: addresses.hostname, set: { retiredAt: null },
      setWhere: eq(addresses.publicationId, publicationId) }).returning()
  if (!row) throw new PublicError('That world label is already reserved.')
  await tx.update(addresses).set({ retiredAt: now }).where(and(
    eq(addresses.publicationId, publicationId), eq(addresses.kind, 'paid'),
    isNull(addresses.retiredAt), ne(addresses.hostname, hostname),
  ))
}

export async function downgradeIfExpired(tx: Transaction, account: Account, now: Date): Promise<Account> {
  if (!account.paidUntil || paid(account.paidUntil, now)) return account
  const published = await tx.select({ id: publications.id }).from(publications)
    .innerJoin(machines, eq(machines.id, publications.machineId))
    .where(publishedBy(account.id))
    .orderBy(asc(publications.publishedAt), asc(publications.id))
  const survivor = published.find(row => row.id === account.downgradeServer) ?? published[0]
  if (survivor) await reserveFreeAddress(tx, survivor.id)
  const suspended = published.filter(row => row !== survivor).map(row => row.id)
  if (suspended.length) {
    await tx.update(publications).set({ publishedAt: null }).where(inArray(publications.id, suspended))
  }
  const [next] = await tx.update(accounts).set({ paidUntil: null, downgradeServer: null,
    freeServer: survivor?.id ?? account.freeServer,
    freeChangedAt: survivor && survivor.id !== account.freeServer ? now : account.freeChangedAt })
    .where(eq(accounts.id, account.id)).returning()
  return next
}

export async function reconcileDowngrades(now: Date) {
  const expired = await db().select({ id: accounts.id }).from(accounts).where(lte(accounts.paidUntil, now))
  for (const account of expired) {
    await db().transaction(async tx => downgradeIfExpired(tx, await lockAccount(tx, account.id), now))
  }
}

export async function publish(tx: Transaction, account: Account, machine: Machine, input: {
  serverId: string; world: string
}, now: Date) {
  const target = [publications.machineId, publications.serverId]
  const [publication] = await tx.insert(publications)
    .values({ machineId: machine.id, serverId: input.serverId })
    .onConflictDoUpdate({ target, set: { serverId: input.serverId } })
    .returning()
  if (publication.suspendedAt) throw new PublicError('This publication was suspended.', 403)

  if (paid(account.paidUntil, now)) {
    if (!account.handle) throw new PublicError('Choose a handle at ownhost.dev/account before publishing.')
    await paidAddress(tx, publication.id, `${input.world}.${account.handle}.ownhost.dev`, now)
  } else {
    const slot = nextFreeSlot(account, publication.id, now)
    if (!slot) throw new PublicError('You can switch your Free server once every seven days.')
    if (slot.changed) {
      if (account.freeServer) {
        await tx.update(publications).set({ publishedAt: null }).where(eq(publications.id, account.freeServer))
      }
      await tx.update(accounts).set({ freeServer: slot.freeServer, freeChangedAt: slot.freeChangedAt })
        .where(eq(accounts.id, account.id))
    }
    await reserveFreeAddress(tx, publication.id)
  }
  if (!publication.publishedAt) {
    await tx.update(publications).set({ publishedAt: now }).where(eq(publications.id, publication.id))
  }
}

export async function removePublication(tx: Transaction, account: Account, machine: Machine,
  input: { action: 'unpublish' | 'delete-free'; serverId: string }, now: Date,
) {
  const [publication] = await tx.select().from(publications).where(and(
    eq(publications.machineId, machine.id), eq(publications.serverId, input.serverId),
  ))
  if (!publication) return
  if (input.action === 'unpublish') {
    await tx.update(publications).set({ publishedAt: null }).where(eq(publications.id, publication.id))
    return
  }
  if (!paid(account.paidUntil, now)) {
    throw new PublicError('Unpublish the server to stop using its Free address.')
  }
  await tx.update(addresses).set({ retiredAt: now }).where(and(
    eq(addresses.publicationId, publication.id), eq(addresses.kind, 'free'), isNull(addresses.retiredAt),
  ))
}
