import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Network, Save } from 'lucide-react'
import { label, type Instance } from '../common/index.ts'
import { joinAddress } from './model.ts'
import { HostedMinecraft } from './hosted.tsx'
import { proxyText } from './proxy.tsx'
import { Badge, CopyValue, Failure, Field, Panel, useTask, useWorkspace } from './ui.tsx'

export function NetworkingPanel({ server }: { server: Instance }) {
  const {
    snapshot: { config, host, hosted },
  } = useWorkspace()
  const { hostname, port } = server.config.minecraft
  const address = joinAddress(config, hostname)
  return (
    <Panel
      title="Minecraft networking"
      icon={<Network />}
      action={
        <Link className="quiet-link" to="/settings" search={{ tab: 'proxy' }}>
          Proxy settings
        </Link>
      }
    >
      <div className="panel-body stack networking-details">
        <div className="toolbar" role="status">
          <Badge state={host.proxy}>{proxyText[host.proxy]}</Badge>
          <Badge state={server.status}>Server: {server.status}</Badge>
        </div>
        <p className="subtle">
          Local Minecraft listener: <code>127.0.0.1:{port}</code>
        </p>
        {hosted ? (
          <HostedMinecraft key={server.id} server={server} hosted={hosted} />
        ) : (
          <>
            {address ? (
              <div className="stack">
                <p>Saved Java join address</p>
                <CopyValue key={address} value={address} label="Saved Java join address" />
                {host.proxy !== 'connected' && (
                  <p className="subtle">Public forwarding requires a connected proxy.</p>
                )}
              </div>
            ) : (
              <p className="subtle">Public Minecraft is disabled for this server.</p>
            )}
            <MinecraftRoute key={`${server.id}:${hostname ?? ''}`} id={server.id} savedHostname={hostname} />
          </>
        )}
      </div>
    </Panel>
  )
}

function MinecraftRoute({ id, savedHostname }: { id: string; savedHostname?: string }) {
  const {
    client,
    snapshot: { config },
  } = useWorkspace()
  const task = useTask()
  const [enabled, setEnabled] = useState(Boolean(savedHostname))
  const [hostname, setHostname] = useState(savedHostname ?? '')
  const nextHostname = enabled ? hostname.trim() : undefined

  function save() {
    return task.run(async () => {
      if (enabled && !label.safeParse(nextHostname).success) {
        throw Error('Use 1–63 lowercase letters, digits or hyphens, without a leading or trailing hyphen.')
      }
      const current = await client.call('servers.get', { id })
      if (current.minecraft.hostname !== savedHostname) {
        throw Error('The saved hostname changed. Reload this page before saving again.')
      }
      await client.call('servers.apply', {
        id,
        config: { ...current, minecraft: { ...current.minecraft, hostname: nextHostname } },
      })
    }, 'Minecraft networking saved.')
  }

  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <label className="toolbar">
        <input
          type="checkbox"
          checked={enabled}
          disabled={task.pending}
          onChange={(event) => setEnabled(event.currentTarget.checked)}
        />
        Enable public Minecraft
      </label>
      <Field label="Minecraft hostname label">
        <input
          value={hostname}
          onChange={(event) => setHostname(event.currentTarget.value)}
          disabled={!enabled || task.pending}
          maxLength={63}
          autoCapitalize="none"
          spellCheck={false}
          placeholder="survival"
        />
      </Field>
      <p className="subtle">
        Use one label before <code>.{config.domain}</code>. Saving does not restart Minecraft.
      </p>
      <Failure>{task.error}</Failure>
      <div className="toolbar">
        <button className="primary" disabled={task.pending || nextHostname === savedHostname}>
          <Save /> {task.pending ? 'Saving…' : 'Save networking'}
        </button>
      </div>
    </form>
  )
}
