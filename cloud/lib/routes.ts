import { and, eq, gt, isNotNull, isNull, lte, or } from 'drizzle-orm'
import { accounts, addresses, machines, publications } from './schema'

export function liveAddress(now: Date) {
  return and(isNotNull(publications.publishedAt), isNull(publications.suspendedAt),
    isNull(machines.revokedAt), isNull(accounts.suspendedAt), isNull(addresses.retiredAt), isNull(addresses.suspendedAt),
    or(and(gt(accounts.paidUntil, now), eq(addresses.onlyOnFree, false)),
      and(or(isNull(accounts.paidUntil), lte(accounts.paidUntil, now)),
        eq(addresses.kind, 'free'), eq(publications.id, accounts.freeServer))))
}

export const linkedMachine = and(isNotNull(machines.accountId), isNull(machines.revokedAt))
