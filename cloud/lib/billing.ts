import { eq } from 'drizzle-orm'
import Stripe from 'stripe'
import { origin } from './auth'
import { db, required } from './db'
import { accounts } from './schema'
import { entitlementEnd, paid } from './policy'
import { lockAccount, PublicError } from './publications'

// The webhook secret counts too: without it, customers would be charged but never get Paid access.
export const paidPlanOpen = () =>
  Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_ID && process.env.STRIPE_WEBHOOK_SECRET)

export const stripeClient = () => new Stripe(required('STRIPE_SECRET_KEY'), { timeout: 8_000, maxNetworkRetries: 1 })
const idOf = (value: string | { id: string } | null | undefined) =>
  typeof value === 'string' ? value : value?.id
const canManage = (status: Stripe.Subscription.Status) => status !== 'canceled' && status !== 'incomplete_expired'

export async function checkout(accountId: string) {
  if (!paidPlanOpen()) throw new PublicError('The Paid plan is not available yet.', 503)
  const stripe = stripeClient()
  return db().transaction(async tx => {
    const account = await lockAccount(tx, accountId)
    if (account.suspendedAt) throw new PublicError('This account is suspended.', 403)
    const customer = account.stripeCustomer ?? (await stripe.customers.create({
      email: account.email, metadata: { ownhostAccount: account.id },
    }, { idempotencyKey: `ownhost-customer-${account.id}` })).id
    if (!account.stripeCustomer) {
      await tx.update(accounts).set({ stripeCustomer: customer }).where(eq(accounts.id, accountId))
    }
    if (account.stripeSubscription) {
      const subscription = await stripe.subscriptions.retrieve(account.stripeSubscription)
      if (canManage(subscription.status) || paid(account.paidUntil, new Date())) return openPortal(customer)
    }
    if (account.stripeCheckout) {
      const pending = await stripe.checkout.sessions.retrieve(account.stripeCheckout)
      if (pending.status === 'open' && pending.url) return pending.url
      const pendingSubscription = idOf(pending.subscription)
      if (pending.status === 'complete' && pendingSubscription && pendingSubscription !== account.stripeSubscription) {
        const subscription = await stripe.subscriptions.retrieve(pendingSubscription)
        if (canManage(subscription.status)) return openPortal(customer)
      }
    }
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription', customer, client_reference_id: account.id,
      line_items: [{ price: required('STRIPE_PRICE_ID'), quantity: 1 }],
      billing_address_collection: 'required', customer_update: { address: 'auto' },
      automatic_tax: { enabled: true },
      success_url: new URL('/account?billing=confirming', origin()).toString(),
      cancel_url: new URL('/account', origin()).toString(),
    }, { idempotencyKey: `ownhost-checkout-${account.id}-${account.stripeCheckout ?? 'first'}` })
    if (!session.url) throw new Error('Stripe did not return a checkout URL')
    await tx.update(accounts).set({ stripeCheckout: session.id }).where(eq(accounts.id, accountId))
    return session.url
  })
}

export async function openPortal(customer: string) {
  const session = await stripeClient().billingPortal.sessions.create({ customer,
    return_url: new URL('/account', origin()).toString(),
  })
  return session.url
}

export async function reconcileStripe(event: Stripe.Event, stripe = stripeClient()) {
  let customer: string | undefined
  let subscriptionId: string | undefined
  switch (event.type) {
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      customer = idOf(event.data.object.customer)
      subscriptionId = event.data.object.id
      break
    case 'invoice.paid':
    case 'invoice.payment_failed':
      customer = idOf(event.data.object.customer)
      subscriptionId = idOf(event.data.object.parent?.subscription_details?.subscription)
      break
    default: return
  }
  if (!customer || !subscriptionId) return
  const [owner] = await db().select({ id: accounts.id }).from(accounts)
    .where(eq(accounts.stripeCustomer, customer))
  if (!owner) return

  const price = required('STRIPE_PRICE_ID')
  await db().transaction(async tx => {
    const account = await lockAccount(tx, owner.id)
    if (account.stripeSubscription && account.stripeSubscription !== subscriptionId) {
      const previous = await stripe.subscriptions.retrieve(account.stripeSubscription)
      if (canManage(previous.status)) return
      const pending = account.stripeCheckout ? await stripe.checkout.sessions.retrieve(account.stripeCheckout) : null
      if (idOf(pending?.subscription) !== subscriptionId) return
    }
    const subscription = await stripe.subscriptions.retrieve(subscriptionId)
    if (subscription.items.data.length !== 1 || subscription.items.data[0].price.id !== price) return
    const invoices = await stripe.invoices.list({ subscription: subscription.id, status: 'paid', limit: 1 })
    const invoice = invoices.data[0]
    if (!invoice) return
    if (invoice.customer_address?.country !== 'US') {
      console.error('Stripe payment requires operator review: non-US billing address.', invoice.id)
      return
    }
    const line = invoice.lines.data.find(item => idOf(item.pricing?.price_details?.price) === price)
    if (!line) return
    const paidThrough = new Date(line.period.end * 1000)
    const automaticRenewal = !subscription.cancel_at_period_end && !subscription.cancel_at &&
      (canManage(subscription.status) || subscription.cancellation_details?.reason === 'payment_failed')
    const end = entitlementEnd(paidThrough, automaticRenewal)
    const expiry = end <= new Date() && !account.paidUntil ? null : end
    await tx.update(accounts).set({ stripeSubscription: subscription.id, paidThrough, paidUntil: expiry })
      .where(eq(accounts.id, account.id))
  })
}
