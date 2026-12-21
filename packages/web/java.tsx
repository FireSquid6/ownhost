import { useEffect, useState } from 'react'
import { Coffee, HardDrive } from 'lucide-react'
import type { Job, JavaEntry } from '../common/index.ts'
import { isActiveJob, maintenanceBusy, memorySize } from './model.ts'
import { JobStatus } from './telemetry.tsx'
import {
  Confirm,
  Empty,
  Failure,
  Field,
  Loading,
  onSubmit,
  PageTitle,
  Panel,
  useQuery,
  useTask,
  useWorkspace,
} from './ui.tsx'

const diskSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${bytes.toLocaleString()} bytes` : memorySize(bytes / (1024 * 1024))

export function JavaPage() {
  return (
    <>
      <PageTitle
        eyebrow="RUNTIME / SOFTWARE"
        title="Java and cache"
        description="Manage the runtimes and downloads shared by all servers and templates."
      />
      <JavaPanel />
      <CachePanel />
    </>
  )
}

export function ConsoleJava() {
  const [open, setOpen] = useState(false)
  return (
    <details className="panel console-java" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Manage Java</summary>
      {open && <JavaPanel />}
    </details>
  )
}

function JavaPanel() {
  const { client, snapshot } = useWorkspace()
  const task = useTask()
  const list = useQuery('java.list')
  const { reload } = list
  const [updates, setUpdates] = useState<JavaEntry[]>()
  const [submitted, setSubmitted] = useState<Job>()
  const [remove, setRemove] = useState<number>()
  const job = submitted
    ? (snapshot.jobs.find((job) => job.id === submitted.id) ?? submitted)
    : snapshot.jobs.find((job) => job.action === 'java.install')
  const active = !!job && isActiveJob(job.state)
  const busy = active || maintenanceBusy(snapshot)
  useEffect(() => {
    if (job?.id && !active) reload()
  }, [job?.id, active, reload])

  function install(major: number, update = false) {
    void task.run(async () => {
      setSubmitted(await client.call('java.install', { major, ...(update && { update }) }))
    })
  }

  return (
    <Panel title="Managed Java" icon={<Coffee />}>
      <div className="panel-body stack java-workflow">
        <p className="subtle">
          Servers can install Java automatically on start. To use an external Java executable, set{' '}
          <code>javaPath</code> in the server or template’s Launch settings.
        </p>
        {job && <JobStatus job={job} />}
        <Failure>{list.error}</Failure>
        <Failure>{task.error}</Failure>
        {!list.data && !list.error && <Loading />}
        {list.data?.length ? (
          <ul className="flat-list java-entries">
            {list.data.map((entry) => {
              const update = updates?.find(
                (item) => item.major === entry.major && item.version === entry.version,
              )?.update
              const size = entry.bytes === undefined ? undefined : diskSize(entry.bytes)
              return (
                <li key={entry.major}>
                  <div>
                    <strong>
                      Java {entry.major} · {entry.version}
                    </strong>
                    <small className="block">{entry.path}</small>
                    {size && <small className="block">{size}</small>}
                    <small className="block">
                      {entry.users.length ? `Used by: ${entry.users.join(', ')}` : 'No configured users'}
                    </small>
                    {update && <small className="block">Update available: {update}</small>}
                  </div>
                  <div className="toolbar">
                    {update && (
                      <button disabled={busy || task.pending} onClick={() => install(entry.major, true)}>
                        Update
                      </button>
                    )}
                    <button
                      disabled={busy || task.pending || entry.users.length > 0}
                      onClick={() => setRemove(entry.major)}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          list.data && <Empty>No managed Java versions installed.</Empty>
        )}
        <div className="toolbar">
          <button
            disabled={task.pending}
            onClick={() =>
              void task.run(async () => {
                setUpdates(await client.call('java.list', { check: true }))
              }, 'Java update check completed.')
            }
          >
            Check for updates
          </button>
          <button disabled={task.pending} onClick={reload}>
            Refresh Java list
          </button>
        </div>
        <form className="toolbar" onSubmit={(event) => install(Number(onSubmit(event).get('major')))}>
          <Field label="Java major version">
            <input name="major" type="number" min={8} max={99} step={1} required placeholder="e.g. 21" />
          </Field>
          <button className="primary" disabled={active || task.pending}>
            Install Java
          </button>
        </form>
      </div>
      {remove !== undefined && (
        <Confirm
          title={`Remove Java ${remove}?`}
          description="Server files and cached downloads are not removed."
          label="Remove Java"
          onClose={() => setRemove(undefined)}
          action={async () => {
            await client.call('java.remove', { major: remove })
            reload()
          }}
        />
      )}
    </Panel>
  )
}

function CachePanel() {
  const { client, snapshot } = useWorkspace()
  const cache = useQuery('cache.info')
  const [clear, setClear] = useState(false)
  const busy = maintenanceBusy(snapshot)
  const { reload } = cache
  useEffect(() => {
    if (!busy) reload()
  }, [busy, reload])
  return (
    <Panel title="Shared download cache" icon={<HardDrive />}>
      <div className="panel-body stack">
        <p className="subtle">
          Cached downloads speed up future installs. Clearing the cache does not remove installed software or
          Java.
        </p>
        <Failure>{cache.error}</Failure>
        {cache.data ? (
          <dl>
            <dt>Files</dt>
            <dd>{cache.data.files}</dd>
            <dt>Size</dt>
            <dd>{diskSize(cache.data.bytes)}</dd>
          </dl>
        ) : (
          !cache.error && <Loading />
        )}
        <div className="toolbar">
          <button onClick={reload}>Refresh cache size</button>
          <button className="danger" disabled={busy || !cache.data?.files} onClick={() => setClear(true)}>
            Clear cache
          </button>
        </div>
        {busy && <p className="subtle">Wait for active downloads and server transitions to finish.</p>}
      </div>
      {clear && (
        <Confirm
          title="Clear download cache?"
          description="Future installs will download any files they need again."
          label="Clear cache"
          onClose={() => setClear(false)}
          action={async () => {
            await client.call('cache.clear')
            reload()
          }}
        />
      )}
    </Panel>
  )
}
