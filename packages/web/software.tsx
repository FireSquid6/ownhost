import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Package } from 'lucide-react'
import type { Job, Software, Status } from '../common/index.ts'
import { isActiveJob } from './model.ts'
import { JobStatus } from './telemetry.tsx'
import { Empty, Failure, Field, Loading, onSubmit, Panel, useQuery, useTask, useWorkspace } from './ui.tsx'

const distributions = {
  vanilla: 'Vanilla',
  paper: 'Paper',
  fabric: 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  modrinth: 'Modrinth',
} satisfies Record<Software['type'], string>

function PackSearch({ onSelect }: { onSelect: (project: string) => void }) {
  const [query, setQuery] = useState('')
  const packs = useQuery('modrinth.search', { query })
  return (
    <div className="stack">
      <form
        className="toolbar"
        onSubmit={(event) => {
          const next = String(onSubmit(event).get('query')).trim()
          if (next === query) packs.reload()
          else setQuery(next)
        }}
      >
        <Field label="Find a Modrinth pack">
          <input name="query" type="search" maxLength={256} placeholder="Search by name" />
        </Field>
        <button>Search packs</button>
      </form>
      <Failure>{packs.error}</Failure>
      {packs.data?.length ? (
        <ul
          className="flat-list pack-results"
          aria-label={query ? 'Search results' : 'Popular Modrinth packs'}
        >
          {packs.data.map((pack) => (
            <li key={pack.id}>
              <div>
                <strong>{pack.title}</strong>
                <small className="block">{pack.description}</small>
              </div>
              <button type="button" onClick={() => onSelect(pack.slug)}>
                Select<span className="sr-only"> {pack.title}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : packs.data ? (
        <Empty>No modpacks found.</Empty>
      ) : (
        !packs.error && <Loading />
      )}
    </div>
  )
}

export function SoftwarePanel({
  id,
  template = false,
  status,
}: {
  id: string
  template?: boolean
  status?: Status
}) {
  const { client, snapshot } = useWorkspace()
  const task = useTask()
  const [type, setType] = useState<Software['type']>('vanilla')
  const [source, setSource] = useState<'project' | 'file'>('project')
  const [project, setProject] = useState('')
  const [uploaded, setUploaded] = useState('')
  const [submitted, setSubmitted] = useState<Job>()
  const { data: files, error, reload } = useQuery('files.list', { id, template, path: 'data' })
  const hasData = files?.some((file) => template || file.name !== 'eula.txt' || file.directory)
  const ambiguous = snapshot.templates.includes(id) && snapshot.servers.some((server) => server.id === id)
  const job = submitted
    ? (snapshot.jobs.find((job) => job.id === submitted.id) ?? submitted)
    : !ambiguous
      ? snapshot.jobs.find((job) => job.server === id && job.action === 'software.install')
      : undefined
  const active = !!job && isActiveJob(job.state)
  useEffect(() => {
    if (job?.id && !active) reload()
  }, [job?.id, active, reload])

  async function install(data: FormData) {
    const minecraftVersion = String(data.get('minecraftVersion') ?? '').trim()
    const version = String(data.get('version') ?? '').trim()
    const software: Software = {
      type,
      ...(minecraftVersion && { minecraftVersion }),
      ...(version && { version }),
    }
    if (type !== 'modrinth' && !minecraftVersion) throw new Error('Enter a Minecraft version.')
    if (type === 'modrinth' && source === 'project') {
      software.project = project.trim()
      if (!software.project) throw new Error('Select a modpack or enter a project slug, ID or URL.')
    }
    if (type === 'modrinth' && source === 'file') {
      const file = data.get('archive')
      if (!(file instanceof File) || !/\.mrpack$/i.test(file.name))
        throw new Error('Select a .mrpack archive.')
      const suffix = Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) =>
        part.toString(16).padStart(8, '0'),
      ).join('')
      const path = `modpack-${suffix}.mrpack`
      await client.upload({ id, template, path }, file)
      setUploaded(path)
      software.file = path
    }
    setSubmitted(await client.call('software.install', { id, template, software }))
  }

  const stopped = template || status === 'stopped' || status === 'failed'
  const target = template ? '/template/$id' : '/server/$id'
  return (
    <Panel title="Install software" icon={<Package />}>
      <div className="panel-body stack software-panel">
        <p className="subtle">
          Install into an empty data directory. Existing software cannot be updated here.
        </p>
        <div className="toolbar">
          <Link className="button" to={target} params={{ id }} search={{ tab: 'launch' }}>
            Edit launch settings
          </Link>
          <Link className="button" to="/java">
            Manage Java and cache
          </Link>
        </div>
        {job && <JobStatus job={job} />}
        {uploaded && (
          <p>
            Uploaded archive kept in{' '}
            <Link to={target} params={{ id }} search={{ tab: 'files' }}>
              Files
            </Link>
            : <code>{uploaded}</code>
          </p>
        )}
        <Failure>{error || task.error}</Failure>
        {!stopped && <Empty>Stop this server before installing software.</Empty>}
        {stopped && !active && hasData && <Empty>The data directory is not empty.</Empty>}
        {(hasData || error) && (
          <button type="button" onClick={reload}>
            Recheck data directory
          </button>
        )}
        {!files && !error && <Loading />}
        {stopped && !active && hasData === false && (
          <>
            <Field label="Distribution">
              <select
                value={type}
                disabled={task.pending}
                onChange={(event) => setType(event.target.value as Software['type'])}
              >
                {Object.entries(distributions).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            {type === 'modrinth' && (
              <>
                <Field label="Modpack source">
                  <select
                    value={source}
                    disabled={task.pending}
                    onChange={(event) => setSource(event.target.value === 'file' ? 'file' : 'project')}
                  >
                    <option value="project">Modrinth project</option>
                    <option value="file">Upload .mrpack</option>
                  </select>
                </Field>
                {source === 'project' && <PackSearch onSelect={setProject} />}
              </>
            )}
            <form
              className="stack"
              onSubmit={(event) => {
                const data = onSubmit(event)
                void task.run(() => install(data))
              }}
            >
              <fieldset className="stack" disabled={task.pending}>
                <Field label={type === 'modrinth' ? 'Minecraft version (optional)' : 'Minecraft version'}>
                  <input name="minecraftVersion" required={type !== 'modrinth'} placeholder="e.g. 1.21.1" />
                </Field>
                {type === 'modrinth' && source === 'project' && (
                  <Field label="Modrinth project slug, ID or URL">
                    <input value={project} required onChange={(event) => setProject(event.target.value)} />
                  </Field>
                )}
                {type === 'modrinth' && source === 'file' ? (
                  <Field label="Modpack archive (.mrpack)">
                    <input name="archive" type="file" accept=".mrpack" required />
                  </Field>
                ) : (
                  <Field
                    label={
                      type === 'modrinth' ? 'Version ID (optional)' : 'Build or loader version (optional)'
                    }
                  >
                    <input name="version" placeholder="Latest compatible" />
                  </Field>
                )}
                <button className="primary">{task.pending ? 'Submitting…' : 'Install software'}</button>
              </fieldset>
            </form>
          </>
        )}
      </div>
    </Panel>
  )
}
