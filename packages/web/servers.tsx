import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { Boxes, Plus, Trash2 } from 'lucide-react'
import { id as idSchema } from '../common/index.ts'
import Console from './Console.tsx'
import { BackupsPanel } from './backups.tsx'
import { ConfigEditor } from './config.tsx'
import { FilesPanel } from './files.tsx'
import { ConsoleJava } from './java.tsx'
import { PropertiesPanel, PlayersPanel } from './minecraft.tsx'
import { publicJoinAddress } from './model.ts'
import { NetworkingPanel } from './networking.tsx'
import { SoftwarePanel } from './software.tsx'
import { Lifecycle, StartupProgress } from './telemetry.tsx'
import {
  Badge,
  Confirm,
  CopyValue,
  Dialog,
  Empty,
  Failure,
  Field,
  onSubmit,
  PageTitle,
  Panel,
  useTask,
  useWorkspace,
} from './ui.tsx'

export function TemplatesPage() {
  const { snapshot } = useWorkspace()
  const [create, setCreate] = useState(false)
  return (
    <>
      <PageTitle title="Templates" description="New servers get an independent copy of the template.">
        <button className="primary" onClick={() => setCreate(true)}>
          <Plus /> New template
        </button>
      </PageTitle>
      <Panel title="Saved templates" icon={<Boxes />}>
        {snapshot.templates.length ? (
          <ul className="flat-list">
            {snapshot.templates.map((id) => (
              <li key={id}>
                <Link to="/template/$id" params={{ id }}>
                  {id}
                </Link>
                <Link className="button" to="/template/$id" params={{ id }} search={{ tab: 'files' }}>
                  Files
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No templates yet.</Empty>
        )}
      </Panel>
      {create && <CreateDialog resource="templates" onClose={() => setCreate(false)} />}
    </>
  )
}

export function CreateDialog({
  resource,
  onClose,
}: {
  resource: 'servers' | 'templates'
  onClose: () => void
}) {
  const { client, snapshot } = useWorkspace()
  const task = useTask()
  const navigate = useNavigate()
  const server = resource === 'servers'
  const templates = snapshot.templates
  return (
    <Dialog title={server ? 'Create server' : 'Create template'} onClose={onClose} busy={task.pending}>
      <form
        className="stack"
        onSubmit={(event) => {
          const data = onSubmit(event)
          void task.run(
            async () => {
              const id = String(data.get('id')).trim()
              if (!idSchema.safeParse(id).success)
                throw new Error(
                  'Use a letter or digit followed by letters, digits, underscores or hyphens (up to 63 characters).',
                )
              const template = data.get('template'),
                name = data.get('name'),
                memory = data.get('memory'),
                hostname = data.get('hostname'),
                port = data.get('port')
              await client.call(`${resource}.create`, {
                id,
                ...(server
                  ? {
                      ...(template && { template }),
                      ...(name && { name }),
                      ...(memory && { memoryMB: Number(memory) }),
                      ...(hostname && { hostname }),
                      ...(port && { port: Number(port) }),
                    }
                  : {}),
              })
              onClose()
              await navigate({
                to: server ? '/server/$id' : '/template/$id',
                params: { id },
                search: { tab: template ? 'config' : 'software' },
              })
            },
            server ? 'Server created.' : 'Template created.',
          )
        }}
      >
        <Field label={server ? 'Server ID' : 'Template ID'}>
          <input name="id" placeholder={server ? 'survival' : 'fabric'} required maxLength={63} />
        </Field>
        {server && (
          <>
            <Field label="Template (optional)">
              <select name="template">
                <option value="">Start empty</option>
                {templates.map((id) => (
                  <option key={id}>{id}</option>
                ))}
              </select>
            </Field>
            <Field label="Display name (optional)">
              <input name="name" placeholder="Use server ID" />
            </Field>
            <Field label="Allocated heap in MiB (optional)">
              <input name="memory" type="number" min={1} placeholder="Use template default" />
            </Field>
            {!snapshot.hosted && (
              <Field label={`Minecraft hostname label (optional) · .${snapshot.config.domain}`}>
                <input name="hostname" placeholder="Not published" />
              </Field>
            )}
            <Field label="Local port (optional)">
              <input name="port" type="number" min={1} max={65535} placeholder="Assign automatically" />
            </Field>
          </>
        )}
        <Failure>{task.error}</Failure>
        <button className="primary" disabled={task.pending}>
          {task.pending ? 'Creating…' : server ? 'Create server' : 'Create template'}
        </button>
      </form>
    </Dialog>
  )
}

export function ServerPage({ id, tab, path }: { id: string; tab?: string; path?: string }) {
  const { snapshot, client } = useWorkspace()
  const navigate = useNavigate()
  const [remove, setRemove] = useState(false)
  const server = snapshot.servers.find((server) => server.id === id)
  if (!server) return <PageTitle title="Server not found" />
  const current = tab ?? 'console'
  const { bind, port } = server.config.minecraft
  const publicAddress = publicJoinAddress(snapshot, server)
  const viaRelay = snapshot.host.proxy === 'connected' && Boolean(publicAddress)
  const address = (viaRelay && publicAddress) || `${bind}:${port}`
  return (
    <>
      <div className="stack server-header">
        <PageTitle title={server.config.name}>
          <div className="toolbar">
            <Badge state={server.status} />
            <Lifecycle key={id} server={server} labeled />
          </div>
        </PageTitle>
        <div className="server-join">
          <p>
            <strong>Join address</strong> · {viaRelay ? 'Public via relay' : 'Local only'}
          </p>
          <CopyValue key={address} value={address} label="Join address" />
          {publicAddress && !viaRelay && (
            <small>
              Public join unavailable:{' '}
              {snapshot.host.proxy === 'disabled' ? 'relay disabled' : 'relay disconnected'}.
            </small>
          )}
          {viaRelay && !snapshot.hosted && <small>Public join also requires working DNS.</small>}
          {server.status !== 'running' && (
            <small>Start the server and wait for it to be running before joining.</small>
          )}
        </div>
      </div>
      {server.error && <Failure>{server.error}</Failure>}
      <StartupProgress id={id} />
      <div className="server-layout">
        <nav className="server-nav" aria-label="Server sections">
          {Object.entries({
            console: 'Console',
            software: 'Software',
            launch: 'Launch',
            files: 'Files',
            properties: 'Properties',
            players: 'Players',
            backups: 'Backups',
            networking: 'Networking',
            config: 'Configuration',
          }).map(([value, label]) => (
            <Link
              key={value}
              to="/server/$id"
              params={{ id }}
              search={{ tab: value }}
              aria-current={current === value ? 'page' : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="server-content">
          {current === 'console' && (
            <>
              <Console id={id} client={client} />
              <ConsoleJava key={id} />
            </>
          )}
          {current === 'software' && <SoftwarePanel key={id} id={id} status={server.status} />}
          {current === 'launch' && <ConfigEditor key={id} resource="servers" id={id} launchOnly />}
          {current === 'files' && (
            <FilesPanel
              key={`${id}:${path ?? ''}`}
              id={id}
              path={path ?? ''}
              onPath={(path) =>
                void navigate({ to: '/server/$id', params: { id }, search: { tab: 'files', path } })
              }
            />
          )}
          {current === 'properties' && <PropertiesPanel key={id} server={server} />}
          {current === 'players' && <PlayersPanel key={id} server={server} />}
          {current === 'backups' && <BackupsPanel key={id} server={server} />}
          {current === 'networking' && <NetworkingPanel server={server} />}
          {current === 'config' && (
            <>
              <ConfigEditor key={id} resource="servers" id={id} />
              <DeletePanel type="server" onDelete={() => setRemove(true)} />
            </>
          )}
        </div>
      </div>
      {remove && <RemoveResource resource="servers" id={id} onClose={() => setRemove(false)} />}
    </>
  )
}

export function TemplatePage({ id, tab, path }: { id: string; tab?: string; path?: string }) {
  const { snapshot } = useWorkspace()
  const navigate = useNavigate()
  const [remove, setRemove] = useState(false)
  if (!snapshot.templates.includes(id))
    return (
      <PageTitle title="Template not found">
        <Link className="button" to="/templates">
          All templates
        </Link>
      </PageTitle>
    )
  const current = tab ?? 'config'
  return (
    <>
      <Link className="quiet-link back-link" to="/templates">
        ← All templates
      </Link>
      <PageTitle title={id} />
      <nav className="tabs" aria-label="Template sections">
        {Object.entries({
          config: 'Configuration',
          software: 'Software',
          launch: 'Launch',
          files: 'Files',
        }).map(([value, label]) => (
          <Link
            key={value}
            to="/template/$id"
            params={{ id }}
            search={{ tab: value }}
            aria-current={current === value ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      {current === 'software' && <SoftwarePanel key={id} id={id} template />}
      {current === 'launch' && <ConfigEditor key={id} resource="templates" id={id} launchOnly />}
      {current === 'files' && (
        <FilesPanel
          key={`${id}:${path ?? ''}`}
          id={id}
          template
          path={path ?? ''}
          onPath={(path) =>
            void navigate({ to: '/template/$id', params: { id }, search: { tab: 'files', path } })
          }
        />
      )}
      {current === 'config' && (
        <>
          <ConfigEditor key={id} resource="templates" id={id} />
          <DeletePanel type="template" onDelete={() => setRemove(true)} />
        </>
      )}
      {remove && <RemoveResource resource="templates" id={id} onClose={() => setRemove(false)} />}
    </>
  )
}

function DeletePanel({ type, onDelete }: { type: string; onDelete: () => void }) {
  return (
    <Panel title={type === 'server' ? 'Delete server' : 'Delete template'} icon={<Trash2 />}>
      <div className="panel-body">
        <button className="danger" onClick={onDelete}>
          <Trash2 /> Delete {type}
        </button>
      </div>
    </Panel>
  )
}

function RemoveResource({
  resource,
  id,
  onClose,
}: {
  resource: 'servers' | 'templates'
  id: string
  onClose: () => void
}) {
  const { client } = useWorkspace()
  const navigate = useNavigate()
  return (
    <Confirm
      title={`Delete ${id}?`}
      description={
        resource === 'servers'
          ? 'This permanently removes the server, including its local data and runtime files.'
          : 'This permanently removes the template and its files. Existing server copies are not affected.'
      }
      label="Delete permanently"
      onClose={onClose}
      action={async () => {
        await client.call(`${resource}.delete`, { id, yes: true })
        await navigate({ to: resource === 'servers' ? '/' : '/templates' })
      }}
    />
  )
}
