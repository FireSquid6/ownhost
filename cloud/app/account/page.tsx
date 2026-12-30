import { and, asc, eq, isNull } from 'drizzle-orm'
import { approveMachine, billing, keepOnFree, revokeMachine, saveHandle, signOut } from '../actions'
import { requireAccount } from '../../lib/auth'
import { db } from '../../lib/db'
import { paidPlanOpen } from '../../lib/billing'
import { paid } from '../../lib/policy'
import { publishedBy } from '../../lib/publications'
import { accounts, addresses, machines, publications } from '../../lib/schema'
import { liveAddress } from '../../lib/routes'

const notices: Record<string, string> = {
  paired: 'Machine approved. Return to your local Ownhost dashboard to publish a server.',
  'pair-invalid': 'Pairing code is invalid, expired, or already used.',
  'pair-limited': 'Too many pairing attempts. Try again later.',
  'bad-handle': 'Choose a non-reserved handle up to 32 characters: lowercase letters, numbers, or interior hyphens.',
  'handle-unavailable': 'That handle is not available or cannot be changed.',
  'billing-unavailable': 'Could not open Stripe. Try again later.',
  'us-billing': 'Paid subscriptions require a US billing address.',
}

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ notice?: string; billing?: string }> }) {
  const params = await searchParams
  const account = await requireAccount()
  const now = new Date()
  const isPaid = paid(account.paidUntil, now)
  const linked = await db().select().from(machines)
    .where(and(eq(machines.accountId, account.id), isNull(machines.revokedAt))).orderBy(asc(machines.name))
  const routes = await db().select({ hostname: addresses.hostname }).from(addresses)
    .innerJoin(publications, eq(publications.id, addresses.publicationId))
    .innerJoin(machines, eq(machines.id, publications.machineId)).innerJoin(accounts, eq(accounts.id, machines.accountId))
    .where(and(eq(accounts.id, account.id), liveAddress(now))).orderBy(asc(addresses.hostname))
  const published = isPaid ? await db().select({ id: publications.id, server: publications.serverId, machine: machines.name })
    .from(publications).innerJoin(machines, eq(machines.id, publications.machineId))
    .where(publishedBy(account.id)).orderBy(asc(publications.publishedAt), asc(publications.id)) : []

  const selection = published.find(row => row.id === account.downgradeServer) ?? published[0]
  const [replacement] = selection ? await db().select({ hostname: addresses.hostname }).from(addresses)
    .where(and(eq(addresses.publicationId, selection.id), eq(addresses.kind, 'free'), isNull(addresses.retiredAt))) : []

  return <>
    <h1>Your account</h1>
    <p>{account.email} · <strong>{isPaid ? 'Paid' : 'Free'}</strong></p>
    {account.suspendedAt && <p role="alert">Publishing is suspended. <a href="mailto:abuse@ownhost.dev">Contact Ownhost</a>.</p>}
    {params.notice && Object.hasOwn(notices, params.notice) && <p role="status" className="notice">{notices[params.notice]}</p>}
    {params.billing === 'confirming' && !isPaid && <p role="status" className="notice">Waiting for Stripe confirmation. Refresh in a moment.</p>}
    <section className="panel">
      <h2>Relay plan</h2>
      {isPaid ? <>
        <p>Publish as many Minecraft Java servers as you want. Your Paid access runs through {account.paidThrough?.toISOString().slice(0, 10)} (UTC).</p>
        {account.handle ? <p>Handle: <code>{account.handle}</code></p> : <form action={saveHandle}>
          <label htmlFor="handle">Permanent handle for your public addresses</label>
          <input id="handle" name="handle" maxLength={32} autoCapitalize="none" required />
          <button>Save handle</button>
        </form>}
        {published.length > 0 && <form action={keepOnFree}>
          <label htmlFor="publication">Server to keep if you return to Free</label>
          <select id="publication" name="publication" defaultValue={account.downgradeServer ?? ''}>
            <option value="">Oldest published server (default)</option>
            {published.map(row => <option key={row.id} value={row.id}>{row.server} · {row.machine}</option>)}
          </select>
          <button>Save selection</button>
          {replacement ? <small>Address on Free: <code>{replacement.hostname}</code></small> :
            <small>Save the selection to see the address before switching plans.</small>}
        </form>}
      </> : <>
        <p>Publish one Minecraft Java server across all your machines. You can switch servers once every seven days.</p>
        {paidPlanOpen() ? <form action={billing}>
          <label><input name="usBilling" value="yes" type="checkbox" required /> I have a US billing address</label>
          <button disabled={Boolean(account.suspendedAt)}>Subscribe for $5 USD/month + applicable tax</button>
        </form> : <p>A Paid plan with unlimited servers and custom addresses is coming soon.</p>}
      </>}
      {account.stripeCustomer && <form action={billing}>
        <button name="action" value="manage">Manage billing in Stripe</button>
      </form>}
    </section>
    <section className="panel">
      <h2>Linked machines</h2>
      <p>Generate a code in the local dashboard under <strong>Config → Proxy</strong>. Only enter codes from machines you control.</p>
      {!account.suspendedAt && <form action={approveMachine}>
        <label htmlFor="code">Pairing code</label>
        <input id="code" name="code" maxLength={12} autoComplete="off" spellCheck={false} required />
        <button>Approve machine</button>
      </form>}
      {linked.length ? <ul>{linked.map(machine => <li key={machine.id}>
        {machine.name}
        <form action={revokeMachine}>
          <input type="hidden" name="id" value={machine.id} />
          <button aria-label={`Revoke ${machine.name}`}>Revoke</button>
        </form>
      </li>)}</ul> : <p>No linked machines.</p>}
    </section>
    <section className="panel">
      <h2>Published addresses</h2>
      <p>Publish or unpublish a world in its local Ownhost dashboard. Published addresses are listed even when Minecraft is offline.</p>
      {routes.length ? <ul>{routes.map(route => <li key={route.hostname}><code>{route.hostname}</code></li>)}</ul> : <p>No published addresses.</p>}
    </section>
    <form action={signOut}><button>Sign out</button></form>
  </>
}
