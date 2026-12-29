import type Stripe from 'stripe'
import { reconcileStripe, stripeClient } from '../../../lib/billing'
import { required } from '../../../lib/db'

export async function POST(request: Request) {
  const signature = request.headers.get('stripe-signature')
  if (!signature) return new Response(null, { status: 400 })
  let event: Stripe.Event
  try {
    event = stripeClient().webhooks.constructEvent(await request.text(), signature, required('STRIPE_WEBHOOK_SECRET'))
  } catch {
    return new Response(null, { status: 400 })
  }
  try {
    await reconcileStripe(event)
    return new Response(null, { status: 204 })
  } catch {
    console.error('Stripe webhook processing failed', event.id, event.type)
    return new Response(null, { status: 503 })
  }
}
