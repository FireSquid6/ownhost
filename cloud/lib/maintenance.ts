import { and, isNull, lt } from 'drizzle-orm'
import { day } from './auth'
import { db } from './db'
import { reconcileDowngrades } from './publications'
import { loginLinks, machines, rateBuckets, sessions } from './schema'

export async function maintain(now = new Date()) {
  await reconcileDowngrades(now)
  await db().delete(loginLinks).where(lt(loginLinks.expiresAt, now))
  await db().delete(sessions).where(lt(sessions.expiresAt, now))
  await db().delete(rateBuckets).where(lt(rateBuckets.expiresAt, new Date(now.getTime() - 6 * day)))
  await db().delete(machines).where(and(isNull(machines.accountId), lt(machines.expiresAt, now)))
}

// Every web Machine runs this; the deletes are idempotent, so overlapping runs are harmless.
export function scheduleMaintenance() {
  const run = () => maintain().catch(() => console.error('Ownhost maintenance failed; it will retry on the next run'))
  void run()
  setInterval(run, day).unref()
}
