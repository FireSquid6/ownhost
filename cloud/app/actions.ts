"use server"

import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { consumeLogin, endSession, rateLimit, requireAccount, sendLogin } from '../lib/auth'
import { checkout, openPortal } from '../lib/billing'
import { db } from '../lib/db'
import { approvePairing, pairingCode } from '../lib/pairing'
import { paid, validHandle } from '../lib/policy'
import { lockAccount, PublicError, publishedBy, reserveFreeAddress } from '../lib/publications'
import { accounts, machines, publications } from '../lib/schema'

const emailSchema = z.email().max(254).transform(value => value.toLowerCase())
const uuid = z.uuid()
const valueOf = (form: FormData, field: string) => String(form.get(field) ?? '').trim()

export async function requestLink(form: FormData) {
  const email = emailSchema.safeParse(valueOf(form, 'email'))
  if (!email.success) redirect('/sign-in?error=email')
  try {
    await sendLogin(email.data)
  } catch {
    console.error('Ownhost could not send a sign-in link')
    redirect('/sign-in?error=delivery')
  }
  redirect('/sign-in?sent=1')
}

export async function verifyLink(form: FormData) {
  if (!await consumeLogin(valueOf(form, 'secret'))) redirect('/sign-in?error=expired')
  redirect('/account')
}

export async function signOut() {
  await endSession()
  redirect('/')
}

export async function approveMachine(form: FormData) {
  const account = await requireAccount()
  const code = valueOf(form, 'code').toUpperCase()
  if (!pairingCode.test(code)) redirect('/account?notice=pair-invalid')
  if (!await rateLimit('pairing-approval', account.id, 12, 10 * 60_000)) {
    redirect('/account?notice=pair-limited')
  }
  const linked = await approvePairing(account.id, code)
  redirect(`/account?notice=${linked ? 'paired' : 'pair-invalid'}`)
}

export async function revokeMachine(form: FormData) {
  const account = await requireAccount()
  const id = uuid.safeParse(valueOf(form, 'id'))
  if (id.success) await db().transaction(async tx => {
    await lockAccount(tx, account.id)
    await tx.update(machines).set({ revokedAt: new Date() }).where(and(eq(machines.accountId, account.id),
      eq(machines.id, id.data), isNull(machines.revokedAt)))
  })
  redirect('/account')
}

export async function saveHandle(form: FormData) {
  const account = await requireAccount()
  const handle = valueOf(form, 'handle').toLowerCase()
  if (!validHandle(handle)) redirect('/account?notice=bad-handle')
  const changed = await db().transaction(async tx => {
    const owner = await lockAccount(tx, account.id)
    if (owner.handle || owner.suspendedAt || !paid(owner.paidUntil, new Date())) return false
    // Serialize claims independently of the account lock so uniqueness races are a normal response.
    await tx.execute(sql`select pg_advisory_xact_lock(1, hashtext(${handle}))`)
    const [existing] = await tx.select({ id: accounts.id }).from(accounts).where(eq(accounts.handle, handle))
    if (existing) return false
    await tx.update(accounts).set({ handle }).where(eq(accounts.id, owner.id))
    return true
  })
  redirect(changed ? '/account' : '/account?notice=handle-unavailable')
}

export async function keepOnFree(form: FormData) {
  const account = await requireAccount()
  const choice = valueOf(form, 'publication')
  if (choice && !uuid.safeParse(choice).success) redirect('/account')
  await db().transaction(async tx => {
    const owner = await lockAccount(tx, account.id)
    if (!paid(owner.paidUntil, new Date())) return
    const [candidate] = await tx.select({ id: publications.id }).from(publications)
      .innerJoin(machines, eq(machines.id, publications.machineId))
      .where(and(choice ? eq(publications.id, choice) : undefined, publishedBy(owner.id)))
      .orderBy(asc(publications.publishedAt), asc(publications.id)).limit(1)
    if (!candidate) return
    await reserveFreeAddress(tx, candidate.id, true)
    await tx.update(accounts).set({ downgradeServer: choice || null }).where(eq(accounts.id, owner.id))
  })
  redirect('/account')
}

export async function billing(form: FormData) {
  const account = await requireAccount()
  const customer = valueOf(form, 'action') === 'manage' ? account.stripeCustomer : null
  if (!customer && valueOf(form, 'usBilling') !== 'yes') redirect('/account?notice=us-billing')
  let url: string
  try {
    url = customer ? await openPortal(customer) : await checkout(account.id)
  } catch (error) {
    if (!(error instanceof PublicError)) {
      console.error('Ownhost billing session failed')
    }
    redirect('/account?notice=billing-unavailable')
  }
  redirect(url)
}
