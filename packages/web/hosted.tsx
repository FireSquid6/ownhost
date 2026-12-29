import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Network } from 'lucide-react'
import { label, type HostedStatus, type Instance } from '../common/index.ts'
import { worldLabel } from './model.ts'
import { Badge, Confirm, CopyValue, Empty, Failure, Field, onSubmit, Panel, useTask, useWorkspace } from './ui.tsx'

const planName = { free: 'Free plan', paid: 'Paid plan' }

function AccountLink() {
  return <a href="https://ownhost.dev/account" target="_blank" rel="noreferrer">Ownhost account ↗</a>
}

export function HostedSettings() {
  const { client, snapshot: { config, hosted, host } } = useWorkspace()
  const task = useTask()
  const [confirm, setConfirm] = useState(false)
  return (
    <Panel title="Ownhost hosted networking" icon={<Network />}>
      <div className="panel-body stack">
        <p>
          Publish Minecraft Java servers without your own VPS. The dashboard and HTTPS are not forwarded.
        </p>
        {!hosted && (
          <>
            {config.proxy.enabled && <p className="subtle">Disable your BYO proxy before linking.</p>}
            <div className="toolbar">
              <button className="primary" disabled={task.pending || config.proxy.enabled}
                onClick={() => void task.run(() => client.call('hosted.start'))}>
                Link to Ownhost
              </button>
            </div>
          </>
        )}
        {hosted?.status === 'waiting' && (
          <>
            <p>Enter this code in your <AccountLink /> to approve this runtime.</p>
            <CopyValue value={hosted.code} label="Link code" />
          </>
        )}
        {hosted?.status === 'linked' && (
          <>
            <div className="toolbar" role="status">
              <Badge state={host.proxy}>
                {host.proxy === 'connected' ? 'Relay connected' : 'Relay disconnected'}
              </Badge>
              <Badge state="idle">{hosted.plan ? planName[hosted.plan] : 'Checking plan'}</Badge>
            </div>
            <p>Publish from each server’s Networking tab. Manage your plan in your <AccountLink />.</p>
          </>
        )}
        {hosted && (
          <div className="toolbar">
            <button
              disabled={task.pending}
              onClick={() => void task.run(() => client.call('hosted.refresh'))}
            >
              Check status
            </button>
            {hosted.status === 'waiting' ? (
              <button
                disabled={task.pending}
                onClick={() => void task.run(() => client.call('hosted.cancel'))}
              >
                Cancel linking
              </button>
            ) : (
              <button disabled={task.pending} onClick={() => setConfirm(true)}>Unlink</button>
            )}
          </div>
        )}
        {hosted?.warning && (
          <p role="status" className="warn-text">Sync failed; retrying. {hosted.warning}</p>
        )}
        <Failure>{task.error}</Failure>
      </div>
      {confirm && hosted?.status === 'linked' && (
        <Confirm title="Unlink from Ownhost" label="Unlink" onClose={() => setConfirm(false)}
          description="Stops hosted forwarding and removes this runtime’s link. Local servers are kept."
          action={() => client.call('hosted.unlink')} />
      )}
    </Panel>
  )
}

export function HostedRoutes() {
  const { snapshot: { hosted, servers } } = useWorkspace()
  const routes = hosted?.status === 'linked'
    ? hosted.routes.filter((route) => servers.some((server) => server.id === route.serverId))
    : []
  return (
    <Panel title="Hosted Java addresses" icon={<Network />}>
      {routes.length ? (
        <ul className="flat-list">
          {routes.map((route) => (
            <li key={route.hostname}>
              <Link to="/server/$id" params={{ id: route.serverId }} search={{ tab: 'networking' }}>
                {route.hostname}
              </Link>
              <small>{route.kind === 'free' ? 'Free' : 'Paid'}</small>
            </li>
          ))}
        </ul>
      ) : <Empty>No hosted Java addresses published.</Empty>}
    </Panel>
  )
}

export function HostedMinecraft({ server, hosted }: { server: Instance; hosted: HostedStatus }) {
  const { client } = useWorkspace()
  const task = useTask()
  const [confirm, setConfirm] = useState(false)
  if (hosted.status !== 'linked') {
    return <p className="subtle">Approve the hosted link in Proxy settings to publish.</p>
  }
  const routes = hosted.routes.filter((route) => route.serverId === server.id)
  const published = routes.length > 0
  const paid = hosted.plan === 'paid'
  const args = { id: server.id }
  return (
    <>
      {routes.map((route) => (
        <CopyValue key={route.hostname} value={route.hostname}
          label={route.kind === 'free' ? 'Free Java address' : 'Paid Java address'} />
      ))}
      {published && (
        <div className="toolbar">
          <button
            disabled={task.pending}
            onClick={() => void task.run(() => client.call('hosted.unpublish', args), 'Unpublished.')}
          >
            Unpublish
          </button>
          {paid && routes.some((route) => route.kind === 'free') && (
            <button disabled={task.pending} onClick={() => setConfirm(true)}>Delete Free address</button>
          )}
        </div>
      )}
      {(!published || (paid && !routes.some((route) => route.kind === 'paid'))) && (
        <form className="stack" onSubmit={(event) => {
          const data = onSubmit(event)
          void task.run(async () => {
            const world = String(data.get('world')).trim()
            if (!label.safeParse(world).success) throw Error('Enter a valid DNS label for the world.')
            await client.call('hosted.publish', { ...args, world })
          }, 'Server published.')
        }}>
          <Field label="World label">
            <input name="world" required maxLength={63} spellCheck={false} autoCapitalize="none"
              defaultValue={worldLabel(server.config.name) || worldLabel(server.id) || 'world'} />
          </Field>
          <p className="subtle">
            Use lowercase letters, digits or hyphens. Publishing does not start the server.
          </p>
          <div className="toolbar">
            <button className="primary" disabled={task.pending}>
              {published ? 'Add Paid address' : 'Publish'}
            </button>
          </div>
        </form>
      )}
      <Failure>{task.error}</Failure>
      {confirm && (
        <Confirm title="Delete Free address" label="Delete Free address" onClose={() => setConfirm(false)}
          description="Releases the Free address, not the local server. You might not get it back."
          action={() => client.call('hosted.delete-free', args)} />
      )}
    </>
  )
}
