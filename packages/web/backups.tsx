import { useState } from 'react'
import { Archive, Download, FolderTree, Pin, RefreshCw, RotateCcw } from 'lucide-react'
import { Link, useNavigate } from '@tanstack/react-router'
import { id as idSchema } from '../common/index.ts'
import type { Instance, Job } from '../common/index.ts'
import { timestamp } from './model.ts'
import {
  Confirm,
  Dialog,
  Empty,
  Failure,
  Field,
  Loading,
  onSubmit,
  PageTitle,
  Panel,
  downloadUrl,
  useQuery,
  useTask,
  useWorkspace,
} from './ui.tsx'

type Backup = { id: string; time: string; paths: string[]; tags: string[]; destination: string }

export function BackupsPage({ id }: { id?: string }) {
  const { snapshot } = useWorkspace()
  const navigate = useNavigate()
  const server = snapshot.servers.find((server) => server.id === id) ?? snapshot.servers[0]
  return (
    <>
      <PageTitle
        eyebrow="RECOVERY"
        title="Backups"
        description="Browse encrypted snapshots, schedule retention, and recover your servers."
      >
        <Link className="button" to="/settings">
          Global backup settings
        </Link>
      </PageTitle>
      {server ? (
        <>
          <div className="toolbar">
            <Field label="Server">
              <select
                value={server.id}
                onChange={(event) => void navigate({ to: '/backups', search: { id: event.target.value } })}
              >
                {snapshot.servers.map((server) => (
                  <option key={server.id} value={server.id}>
                    {server.config.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <BackupsPanel key={server.id} server={server} />
        </>
      ) : (
        <Panel title="Backups" icon={<Archive />}>
          <Empty>Create a server to manage its backups.</Empty>
        </Panel>
      )}
    </>
  )
}

export function BackupsPanel({ server }: { server: Instance }) {
  const { snapshot, client } = useWorkspace()
  const navigate = useNavigate()
  const [destination, setDestination] = useState('')
  const [view, setView] = useState<Backup>()
  const [restore, setRestore] = useState<Backup>()
  const [preview, setPreview] = useState(false)
  const [prune, setPrune] = useState(false)
  const [create, setCreate] = useState(false)
  const task = useTask()
  const destinations = server.config.backups.destinations ?? snapshot.config.backups.destinations
  const args = { id: server.id, ...(destination ? { destination } : {}) }
  const query = useQuery('backups.list', args)
  const next = snapshot.nextBackups[server.id]
  async function start(action: 'backups.create' | 'backups.prune') {
    const job: Job = await client.call(action, args)
    await navigate({ to: '/jobs/$id', params: { id: job.id } })
  }
  return (
    <Panel
      title={`${server.config.name} snapshots`}
      icon={<Archive />}
      action={
        <Link className="quiet-link" to="/server/$id" params={{ id: server.id }} search={{ tab: 'config' }}>
          Server backup settings
        </Link>
      }
    >
      <div className="panel-body stack">
        <div className="toolbar">
          <Field label="Destination">
            <select value={destination} onChange={(event) => setDestination(event.target.value)}>
              <option value="">All configured destinations</option>
              {destinations.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Field>
        </div>
        <div className="toolbar">
          <button
            className="primary"
            disabled={!destinations.length || task.pending}
            onClick={() => setCreate(true)}
          >
            Take backup
          </button>
          <button onClick={() => setPreview(true)}>
            <FolderTree /> Preview selection
          </button>
          <button disabled={!destinations.length} onClick={() => setPrune(true)}>
            Apply retention
          </button>
          <button className="icon-button" aria-label="Refresh snapshots" onClick={query.reload}>
            <RefreshCw />
          </button>
        </div>
        <p className="subtle">
          {next ? `Next scheduled backup: ${timestamp(next)}.` : 'No backup scheduled.'}{' '}
          {destinations.length
            ? `Destinations: ${destinations.join(', ')}.`
            : 'No backup destinations are selected for this server.'}
        </p>
        <Failure>{task.error || query.error}</Failure>
      </div>
      {query.data?.length ? (
        <ul className="flat-list snapshot-list">
          {query.data.map((backup) => {
            const pinned = backup.tags.includes('pinned') || backup.tags.includes('ownhost-pin')
            return (
              <li key={`${backup.destination}:${backup.id}`}>
                <div>
                  <strong>{timestamp(backup.time)}</strong>
                  <small className="block">
                    {backup.destination} · <code>{backup.id.slice(0, 12)}</code>
                    {pinned && ' · pinned'}
                  </small>
                </div>
                <div className="toolbar">
                  <button onClick={() => setView(backup)}>Browse</button>
                  <button
                    disabled={task.pending}
                    onClick={() =>
                      void task.run(async () => {
                        await client.call(pinned ? 'backups.unpin' : 'backups.pin', {
                          id: server.id,
                          destination: backup.destination,
                          snapshot: backup.id,
                        })
                        query.reload()
                      })
                    }
                  >
                    <Pin />
                    {pinned ? 'Unpin' : 'Pin'}
                  </button>
                  <button onClick={() => setRestore(backup)}>
                    <RotateCcw /> Restore
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      ) : query.data ? (
        <Empty>No snapshots found.</Empty>
      ) : (
        !query.error && <Loading />
      )}
      {view && <BrowseDialog id={server.id} backup={view} onClose={() => setView(undefined)} />}
      {restore && <RestoreDialog server={server} backup={restore} onClose={() => setRestore(undefined)} />}
      {preview && <PreviewDialog id={server.id} onClose={() => setPreview(false)} />}
      {prune && (
        <Confirm
          title="Apply snapshot retention?"
          description="This queues pruning for the selected destinations. Snapshots outside the retention policy may be permanently removed. Pinned snapshots are kept."
          label="Queue pruning"
          onClose={() => setPrune(false)}
          action={() => start('backups.prune')}
        />
      )}
      {create && (
        <Confirm
          title="Take a backup?"
          description={
            server.status === 'running'
              ? 'The runtime flushes the world and pauses Minecraft saves during the backup. Mods may continue writing independently.'
              : 'The backup is queued without starting Minecraft.'
          }
          label="Queue backup"
          onClose={() => setCreate(false)}
          action={() => start('backups.create')}
        />
      )}
    </Panel>
  )
}

function PreviewDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error } = useQuery('backups.preview', { id })
  return (
    <Dialog title="Effective backup selection" onClose={onClose}>
      <Failure>{error}</Failure>
      {data ? (
        <div className="two-col">
          {(['include', 'exclude'] as const).map((key) => (
            <div key={key}>
              <h3>{key === 'include' ? 'Included paths' : 'Excluded paths'}</h3>
              {data[key].length ? (
                <ul>
                  {data[key].map((pattern) => (
                    <li key={pattern}>
                      <code>{pattern}</code>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>None</Empty>
              )}
            </div>
          ))}
        </div>
      ) : (
        !error && <Loading />
      )}
    </Dialog>
  )
}

function BrowseDialog({ id, backup, onClose }: { id: string; backup: Backup; onClose: () => void }) {
  const [filter, setFilter] = useState('')
  const args = { id, snapshot: backup.id, destination: backup.destination }
  const query = useQuery('backups.browse', args)
  const entries = query.data?.filter((entry) => entry.path.toLowerCase().includes(filter.toLowerCase()))
  function download(path?: string) {
    return downloadUrl({ ...args, ...(path ? { path: path.replace(/^\/+/, '') } : {}) })
  }
  return (
    <Dialog title={`Snapshot ${backup.id.slice(0, 12)}`} onClose={onClose}>
      <div className="stack">
        <div className="toolbar">
          <input
            type="search"
            aria-label="Filter snapshot paths"
            placeholder="Filter paths…"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          <a className="button" href={download()} download={`${backup.id.slice(0, 12)}.tar`}>
            <Download /> Download snapshot
          </a>
        </div>
        <Failure>{query.error}</Failure>
        {entries ? (
          entries.length ? (
            <ul className="flat-list snapshot-contents">
              {entries.map((entry) => (
                <li key={entry.path}>
                  <div>
                    <code>{entry.path}</code>
                    <small className="block">
                      {entry.type}
                      {entry.size !== undefined && ` · ${entry.size} B`}
                    </small>
                  </div>
                  {['dir', 'file'].includes(entry.type) && (
                    <a
                      className="button icon-button"
                      aria-label={`Download ${entry.path}`}
                      href={download(entry.path)}
                      download={
                        entry.path.split('/').filter(Boolean).at(-1) + (entry.type === 'dir' ? '.tar' : '')
                      }
                    >
                      <Download />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No matching paths.</Empty>
          )
        ) : (
          !query.error && <Loading />
        )}
      </div>
    </Dialog>
  )
}

function RestoreDialog({
  server,
  backup,
  onClose,
}: {
  server: Instance
  backup: Backup
  onClose: () => void
}) {
  const { client, snapshot } = useWorkspace()
  const task = useTask()
  const navigate = useNavigate()
  const [mode, setMode] = useState('clone')
  const stopped = server.status === 'stopped'
  return (
    <Dialog title="Restore snapshot" onClose={onClose} busy={task.pending}>
      <form
        className="stack"
        onSubmit={(event) => {
          const values = onSubmit(event)
          const newId = String(values.get('newId') ?? '')
          const template = String(values.get('template') ?? '')
          const path = String(values.get('path') ?? '').trim()
          if (
            !window.confirm(
              mode === 'clone'
                ? `Restore into new server ${newId}?`
                : `Restore this snapshot into ${server.config.name}?`,
            )
          )
            return
          void task.run(async () => {
            if (mode === 'clone' && !idSchema.safeParse(newId).success)
              throw new Error('Use a valid server ID.')
            if (mode === 'replace' && !stopped) throw new Error('Stop Minecraft before restoring in place.')
            const job: Job = await client.call('backups.restore', {
              id: server.id,
              destination: backup.destination,
              snapshot: backup.id,
              yes: true,
              ...(path && { path }),
              ...(mode === 'clone' && { newId, ...(template && { template }) }),
            })
            onClose()
            await navigate({ to: '/jobs/$id', params: { id: job.id } })
          })
        }}
      >
        <p>
          {server.config.name} · {timestamp(backup.time)} · {backup.destination}
        </p>
        <Field label="Restore mode">
          <select value={mode} onChange={(event) => setMode(event.target.value)}>
            <option value="clone">Restore as a new server</option>
            <option value="replace" disabled={!stopped}>
              Restore in place{!stopped && ' (stop server first)'}
            </option>
          </select>
        </Field>
        {mode === 'clone' ? (
          <>
            <Field label="New server ID">
              <input name="newId" required />
            </Field>
            <Field label="Configuration source">
              <select name="template">
                <option value="">Copy source server configuration</option>
                {snapshot.templates.map((template) => (
                  <option key={template}>{template}</option>
                ))}
              </select>
            </Field>
          </>
        ) : (
          <p className="warn-text">
            A successful safety snapshot is required before affected files are replaced.
          </p>
        )}
        <Field label="Snapshot path (optional)">
          <input name="path" placeholder="Restore the entire snapshot" />
        </Field>
        <Failure>{task.error}</Failure>
        <button
          className={mode === 'clone' ? 'primary' : 'danger'}
          disabled={task.pending || (mode === 'replace' && !stopped)}
        >
          Queue restore
        </button>
      </form>
    </Dialog>
  )
}
