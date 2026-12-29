import { and, eq, gt, isNull } from 'drizzle-orm'
import { digest } from './auth'
import { db } from './db'
import { lockAccount } from './publications'
import { machines } from './schema'

export const pairingCode = /^[A-F0-9]{12}$/

export async function approvePairing(accountId: string, code: string) {
  if (!pairingCode.test(code)) return false
  return db().transaction(async tx => {
    const account = await lockAccount(tx, accountId)
    if (account.suspendedAt) return false
    const [row] = await tx.update(machines).set({ accountId, codeDigest: null })
      .where(and(eq(machines.codeDigest, digest(code)), isNull(machines.accountId),
        isNull(machines.revokedAt), gt(machines.expiresAt, new Date()))).returning({ id: machines.id })
    return Boolean(row)
  })
}
