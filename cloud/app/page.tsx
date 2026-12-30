import Link from 'next/link'
import { connection } from 'next/server'
import { paidPlanOpen } from '../lib/billing'

export default async function Home() {
  // Stripe secrets exist only at runtime, so a prerendered page would always say "Coming soon".
  await connection()
  const open = paidPlanOpen()
  return <>
    <section className="hero">
      <p className="eyebrow">Minecraft Java hosting on your hardware</p>
      <h1>Your worlds stay home. Your friends can still join.</h1>
      <p>Give your Minecraft server a public address without opening a port on your home router or renting a VPS.</p>
      <div className="links"><Link className="button" href="/account">Get a relay</Link> <a href="/docs/managed-relay/">How it works</a></div>
    </section>
    <section className="plans" aria-label="Relay plans">
      <article><h2>Free</h2><p className="price">$0</p><p>Publish one Minecraft Java server across all your linked machines. Get a random <code>free.ownhost.dev</code> address.</p></article>
      <article><h2>Paid</h2>{open ? <p className="price">$5 <small>USD/month</small></p> : <p className="price">Coming soon</p>}<p>Publish as many Minecraft Java servers as you want, with custom addresses like <code>survival.jonathan.ownhost.dev</code>.</p>{open && <small>US billing addresses only. Applicable tax may apply. Shared relay subject to abuse intervention.</small>}</article>
    </section>
    <p>Prefer your own VPS? <a href="/docs/proxy/">Self-host the relay</a> for free, without an account.</p>
  </>
}
