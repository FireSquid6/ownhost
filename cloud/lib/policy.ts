export const week = 7 * 86_400_000
const handleLabel = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/
export const worldLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const reservedHandles = new Set(['www', 'api', 'admin', 'app', 'free', 'relay', 'docs', 'mail', 'support', 'status'])

export function validHandle(handle: string) {
  return handleLabel.test(handle) && !reservedHandles.has(handle)
}

export function paid(paidUntil: Date | null, now: Date) {
  return paidUntil !== null && paidUntil > now
}

export function nextFreeSlot(
  current: { freeServer: string | null; freeChangedAt: Date | null }, publicationId: string, now: Date,
) {
  if (current.freeServer === publicationId) return { changed: false as const }
  if (current.freeChangedAt && now.getTime() < current.freeChangedAt.getTime() + week) return null
  return { changed: true as const, freeServer: publicationId, freeChangedAt: now }
}

export function entitlementEnd(paidThrough: Date, autoRenew: boolean) {
  return autoRenew ? new Date(paidThrough.getTime() + week) : paidThrough
}
