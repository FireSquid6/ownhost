import { useState } from 'react'
import type { FormEvent } from 'react'
import { Network } from 'lucide-react'
import {
  Badge,
  Confirm,
  CopyValue,
  Failure,
  Field,
  onSubmit,
  Panel,
  useTask,
  useWorkspace,
} from './ui.tsx'

export const proxyText = {
  connected: 'Proxy connected',
  disconnected: 'Proxy disconnected',
  disabled: 'Proxy unconfigured',
}

const updateCommand = 'curl -fsSL https://firesquid6.github.io/ownhost/install-proxy.sh | sudo sh'

export function ProxyStatus() {
  const {
    snapshot: { host },
  } = useWorkspace()
  return (
    <>
      <div className="toolbar" role="status">
        <Badge state={host.proxy}>{proxyText[host.proxy]}</Badge>
        {host.proxyVersion && <span>Proxy version: {host.proxyVersion}</span>}
      </div>
      {host.proxyWarning && (
        <div className="stack">
          <p className="warn-text" role="alert">
            {host.proxyWarning}
          </p>
          <p>
            To update the relay, run this command on the VPS instead of the first-time installer command.
          </p>
          <CopyValue value={updateCommand} label="Proxy update command" />
        </div>
      )}
    </>
  )
}

export function ProxySettings() {
  const {
    client,
    snapshot: { config, host },
    refresh,
  } = useWorkspace()
  const task = useTask()
  const [command, setCommand] = useState('')
  const [pairing, setPairing] = useState('')
  const [confirmDisable, setConfirmDisable] = useState(false)
  const endpoint = `${config.proxy.host}:${config.proxy.port}`

  function prepare(event: FormEvent<HTMLFormElement>) {
    const data = onSubmit(event)
    setCommand('')
    void task.run(async () => {
      const host = String(data.get('host')).trim()
      const domain = String(data.get('domain')).trim()
      const result = await client.call('proxy.prepare', { host, domain })
      setCommand(result.command)
    })
  }

  function pair(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (config.proxy.enabled && !window.confirm('Pairing replaces the active proxy settings. Continue?'))
      return
    void task.run(async () => {
      await client.call('proxy.pair', { pairing: pairing.trim() })
      setPairing('')
      setCommand('')
    }, 'Proxy settings saved. Check the connection status above.')
  }

  async function disable() {
    const current = await client.call('config.get')
    await client.call('config.apply', {
      config: { ...current, proxy: { ...current.proxy, enabled: false, exposeAdmin: false } },
    })
  }

  return (
    <Panel title="Proxy" icon={<Network />}>
      <div className="panel-body stack proxy-details">
        <ProxyStatus />
        {config.proxy.enabled && (
          <>
            <p>
              Relay: <code>{endpoint}</code> · Base domain: <code>{config.domain}</code>
            </p>
            {host.proxy === 'disconnected' && (
              <p className="warn-text" role="alert">
                Ownhost retries automatically. Check that the relay is running and its SSH port is reachable,
                then check the status again here.
              </p>
            )}
            <div className="toolbar">
              <button type="button" onClick={refresh}>
                Check status
              </button>
              <button
                type="button"
                disabled={task.pending}
                onClick={() => setConfirmDisable(true)}
              >
                Disable proxy
              </button>
            </div>
          </>
        )}
        <p className="subtle">
          Pairing replaces the saved proxy settings and base domain.
          Public admin forwarding is off after pairing.
        </p>
        <form className="stack" onSubmit={prepare}>
          <h3>1. Prepare the VPS command</h3>
          <Field label="VPS address">
            <input
              name="host"
              required
              placeholder="IPv4 or DNS hostname"
              defaultValue={config.proxy.host}
              spellCheck={false}
              onChange={() => setCommand('')}
              disabled={task.pending}
            />
          </Field>
          <Field label="Base domain">
            <input
              name="domain"
              required
              placeholder="mc.example.com"
              defaultValue={config.domain}
              spellCheck={false}
              onChange={() => setCommand('')}
              disabled={task.pending}
            />
          </Field>
          <div className="toolbar">
            <button type="submit" disabled={task.pending}>Generate installer command</button>
          </div>
        </form>
        <div className="stack">
          <h3>2. Install on the VPS</h3>
          <p>Copy the generated command and run it in a trusted SSH session on your VPS, for first-time setup only.</p>
          {command && <CopyValue value={command} label="VPS installer command" />}
        </div>
        <form className="stack" onSubmit={pair}>
          <h3>3. Paste pairing output</h3>
          <p>
            Copy the entire <code>ownhost-proxy-v1</code> line directly from your trusted VPS session.
            Never paste a line from an untrusted source; it tells Ownhost which relay to trust.
          </p>
          <Field label="Pairing output">
            <textarea
              required
              rows={3}
              value={pairing}
              spellCheck={false}
              disabled={task.pending}
              onChange={(event) => setPairing(event.currentTarget.value)}
            />
          </Field>
          <div className="toolbar">
            <button className="primary" type="submit" disabled={task.pending || !pairing.trim()}>
              Pair proxy
            </button>
          </div>
        </form>
        <Failure>{task.error}</Failure>
        <p className="subtle">
          If pairing fails, check the pasted line and try again. Once connected, point the wildcard DNS
          record (<code>*.{config.domain}</code> for the saved base domain) at your VPS. Use an A record
          for an IPv4 address or a CNAME for a hostname. DNS does not configure TLS certificates.
        </p>
      </div>
      {confirmDisable && (
        <Confirm
          title="Disable proxy"
          description="Public routes and public admin forwarding will stop. Pairing details will be kept."
          label="Disable proxy"
          action={disable}
          onClose={() => setConfirmDisable(false)}
        />
      )}
    </Panel>
  )
}
