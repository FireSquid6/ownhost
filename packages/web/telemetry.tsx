import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  Activity,
  AlertCircle,
  Archive,
  ArrowUpRight,
  Boxes,
  Clock3,
  Cpu,
  HardDrive,
  ListChecks,
  MemoryStick,
  Network,
  Play,
  Plus,
  RotateCw,
  Server,
  Square,
  Terminal,
  Users,
} from 'lucide-react'
import { launchSchema, type EventRecord, type Instance, type Job } from '../common/index.ts'
import {
  attentionJobs,
  chartPaths,
  duration,
  finite,
  historySpan,
  isActiveJob,
  joinAddress,
  lifecycle,
  memorySize,
  playerTotal,
  timestamp,
} from './model.ts'
import type { Point } from './model.ts'
import { ProxyStatus } from './proxy.tsx'
import {
  Badge,
  Confirm,
  Empty,
  Failure,
  Loading,
  PageTitle,
  Panel,
  useQuery,
  useTask,
  useWorkspace,
} from './ui.tsx'

function Metric({
  metric,
  name,
  value,
  detail,
  icon,
  points,
}: {
  metric: 'cpu' | 'memory' | 'disk'
  name: string
  value: string
  detail: string
  icon: React.ReactNode
  points: Point[]
}) {
  const paths = chartPaths(points, metric)
  const seconds = Math.round(historySpan(points) / 1000)
  const leftLabel =
    seconds >= 60 ? `${Math.round(seconds / 60)} min ago` : seconds ? `${seconds}s ago` : 'Up to 60 min'
  return (
    <section className={`panel metric metric-${metric}`} aria-label={name}>
      <div className="metric-heading">
        <div className="tile-icon">{icon}</div>
        <div>
          <h2>{name}</h2>
          <span className="subtle">{detail}</span>
        </div>
        <strong>{value}</strong>
      </div>
      <div className="chart">
        <svg viewBox="0 0 400 76" preserveAspectRatio="none" aria-hidden="true">
          {[6, 22, 38, 54, 70].map((y) => (
            <line className="chart-grid" key={y} x1="0" x2="400" y1={y} y2={y} />
          ))}
          {paths.map((path, index) => {
            if (path.length === 1) {
              const [x, y] = path[0]!.split(',')
              return <circle key={index} cx={x} cy={y} r="2.7" fill="currentColor" />
            }
            const first = path[0]!.split(',')[0],
              last = path.at(-1)!.split(',')[0]
            return (
              <g key={index}>
                <polygon
                  points={`${first},70 ${path.join(' ')} ${last},70`}
                  fill="currentColor"
                  opacity={0.14}
                />
                <polyline
                  points={path.join(' ')}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            )
          })}
        </svg>
        {!paths.some((path) => path.length > 1) && (
          <span className="chart-label">{paths.length ? 'Collecting history' : 'History unavailable'}</span>
        )}
      </div>
      <div className="chart-axis">
        <span>{leftLabel}</span>
        <span>Now</span>
      </div>
    </section>
  )
}

export function Overview({ points }: { points: Point[] }) {
  const { snapshot } = useWorkspace()
  const { servers, host, events, jobs, nextBackups } = snapshot
  const running = servers.filter((server) => server.status === 'running').length
  const heap = servers.reduce((sum, server) => sum + server.config.memoryMB, 0)
  const backupJobs = jobs.filter((job) => job.action.startsWith('backups.')).slice(0, 5)
  const problems = attentionJobs(snapshot)
  const failedServers = servers.filter(
    (server) =>
      server.status === 'failed' &&
      !problems.some((job) => job.server === server.id && job.action.startsWith('servers.')),
  )
  const scheduled = Object.entries(nextBackups).sort((first, second) => first[1] - second[1])
  return (
    <>
      <PageTitle title="Overview">
        <div className="summary" aria-label="Host summary">
          <span>
            <Server />{' '}
            <strong>
              {running}/{servers.length}
            </strong>{' '}
            running
          </span>
          <span title="A plus indicates a partial count">
            <Users /> <strong>{playerTotal(servers)}</strong> players
          </span>
          <span>
            <Clock3 /> Up <strong>{duration(host.uptime)}</strong>
          </span>
        </div>
      </PageTitle>
      {(problems.length > 0 || failedServers.length > 0 || host.proxy === 'disconnected') && (
        <Panel title="Needs attention" icon={<AlertCircle />}>
          <ul className="flat-list">
            {host.proxy === 'disconnected' && (
              <li>
                <p className="warn-text" role="alert">
                  Proxy disconnected. Public routes are unavailable. Ownhost retries automatically.
                </p>
                <Link to="/settings" search={{ tab: 'proxy' }}>
                  Proxy settings
                </Link>
              </li>
            )}
            {problems.map((job) => (
              <li key={job.id}>
                <div>
                  <strong>
                    {servers.find(({ id }) => id === job.server)?.config.name} ·{' '}
                    {job.action === 'backups.create' ? 'Backup failed' : 'Start failed'}
                  </strong>
                  <small className="job-message">{job.message}</small>
                </div>
                <Link to="/jobs/$id" params={{ id: job.id }}>
                  View job
                </Link>
              </li>
            ))}
            {failedServers.map((server) => (
              <li key={server.id}>
                <div>
                  <strong>{server.config.name} · Server failed</strong>
                  {server.error && <small className="job-message">{server.error}</small>}
                </div>
                <Link to="/server/$id" params={{ id: server.id }}>
                  Open console
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <div className="dashboard-grid">
        <Panel
          title="Servers"
          icon={<Server />}
          action={
            <Link className="button primary" to="/" search={{ create: true }}>
              <Plus /> New server
            </Link>
          }
        >
          <ServerTable />
          {servers.length > 0 && (
            <div className="panel-foot">
              <span>
                {servers.length} servers · {memorySize(heap)} configured heap
              </span>
              {host.totalMemoryMB > 0 && heap > host.totalMemoryMB && (
                <span className="warn-text">Configured heap exceeds host memory</span>
              )}
            </div>
          )}
        </Panel>
        <Panel
          title="Activity"
          icon={<Activity />}
          action={
            <Link className="quiet-link" to="/events">
              All events <ArrowUpRight />
            </Link>
          }
        >
          <EventList events={events.slice(0, 6)} />
        </Panel>
      </div>
      <div className="metric-grid">
        <Metric
          metric="cpu"
          name="CPU"
          detail="Host CPU"
          icon={<Cpu />}
          points={points}
          value={finite(host.cpu) === undefined ? '—' : `${Math.round(host.cpu)}%`}
        />
        <Metric
          metric="memory"
          name="Memory"
          detail={finite(host.totalMemoryMB) ? `of ${memorySize(host.totalMemoryMB)}` : 'Host memory'}
          icon={<MemoryStick />}
          points={points}
          value={memorySize(host.memoryMB)}
        />
        <Metric
          metric="disk"
          name="Disk"
          detail={finite(host.totalDiskGB) ? `of ${Math.round(host.totalDiskGB)} GB` : 'Storage in use'}
          icon={<HardDrive />}
          points={points}
          value={finite(host.diskGB) === undefined ? '—' : `${Math.round(host.diskGB)} GB`}
        />
      </div>
      {(host.proxy === 'connected' || (host.proxy === 'disconnected' && host.proxyWarning)) && (
        <Panel
          title="Proxy"
          icon={<Network />}
          action={
            host.proxy === 'connected' && (
              <Link className="quiet-link" to="/settings" search={{ tab: 'proxy' }}>
                Proxy settings
              </Link>
            )
          }
        >
          <div className="panel-body stack proxy-details">
            <ProxyStatus />
          </div>
        </Panel>
      )}
      <Panel title="Backups" icon={<Archive />}>
        <div className="backup-summary">
          <div>
            <h3>Recent jobs</h3>
            <JobList jobs={backupJobs} />
          </div>
          <div>
            <h3>Upcoming backups</h3>
            {scheduled.length ? (
              <ul className="flat-list">
                {scheduled.slice(0, 5).map(([id, time]) => (
                  <li key={id}>
                    <Link to="/server/$id" params={{ id }} search={{ tab: 'backups' }}>
                      {id}
                    </Link>
                    <time>{timestamp(time)}</time>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No backups scheduled.</Empty>
            )}
          </div>
        </div>
      </Panel>
    </>
  )
}

const commandIcons = { start: Play, stop: Square, restart: RotateCw }
export function Lifecycle({ server, labeled = false }: { server: Instance; labeled?: boolean }) {
  const { client } = useWorkspace()
  const task = useTask()
  return (
    <>
      <div className="toolbar server-actions">
        {lifecycle(server.status).map((command) => {
          const Icon = commandIcons[command]
          const label = command[0]!.toUpperCase() + command.slice(1)
          return (
            <button
              key={command}
              className={labeled ? (command === 'start' ? 'primary' : undefined) : 'icon-button'}
              type="button"
              title={`${label} ${server.config.name}`}
              aria-label={labeled ? undefined : `${command} ${server.config.name}`}
              disabled={task.pending}
              onClick={() =>
                void task.run(
                  () => client.call(`servers.${command}`, { id: server.id }),
                  `${label} requested for ${server.config.name}.`,
                )
              }
            >
              <Icon /> {labeled && label}
            </button>
          )
        })}
        {!labeled && (
          <Link
            className="button icon-button"
            to="/server/$id"
            params={{ id: server.id }}
            search={{ tab: 'console' }}
            title={`Console: ${server.config.name}`}
            aria-label={`Console: ${server.config.name}`}
          >
            <Terminal />
          </Link>
        )}
      </div>
      <Failure>{task.error}</Failure>
    </>
  )
}

function ServerTable() {
  const {
    snapshot: { servers, config, host, nextBackups },
  } = useWorkspace()
  if (!servers.length) return <Empty>No servers yet.</Empty>
  return (
    <table className="server-table">
      <thead>
        <tr>
          <th>Server</th>
          <th>Status</th>
          <th>Players</th>
          <th>RAM / heap</th>
          <th>CPU</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        {servers.map((server) => (
          <tr key={server.id}>
            <td data-label="Server">
              <div className="server-cell">
                <div className="tile-icon">
                  <Boxes />
                </div>
                <div>
                  <Link className="server-name" to="/server/$id" params={{ id: server.id }}>
                    {server.config.name}
                  </Link>
                  <small>
                    {(host.proxy === 'connected' && joinAddress(config, server.config.minecraft.hostname)) ||
                      `Local · 127.0.0.1:${server.config.minecraft.port}`}
                  </small>
                  {!!nextBackups[server.id] && (
                    <small title="Next backup">Next backup · {timestamp(nextBackups[server.id]!)}</small>
                  )}
                </div>
              </div>
            </td>
            <td data-label="Status">
              <Badge state={server.status} />
              <StartupProgress id={server.id} />
              {server.error && (
                <small className="warn-text server-error" title={server.error}>
                  {server.error}
                </small>
              )}
            </td>
            <td data-label="Players">
              {server.players ?? '—'}
              {server.players !== undefined && server.maxPlayers !== undefined && (
                <small> / {server.maxPlayers}</small>
              )}
            </td>
            <td data-label="RAM / heap">
              {memorySize(server.memoryMB)} <small>/ {memorySize(server.config.memoryMB)}</small>
            </td>
            <td data-label="CPU">{finite(server.cpu) === undefined ? '—' : `${Math.round(server.cpu!)}%`}</td>
            <td data-label="Actions">
              <Lifecycle server={server} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function EventList({ events }: { events: EventRecord[] }) {
  if (!events.length) return <Empty>No activity recorded.</Empty>
  return (
    <ol className="events">
      {events.map((event) => (
        <li key={event.id} className={event.level}>
          <i className="event-dot" title={event.level} />
          <div>
            <p>
              <span className="sr-only">{event.level}: </span>
              {event.message}
            </p>
            <small>
              {event.server && `${event.server} · `}
              <time dateTime={new Date(event.time).toISOString()}>{timestamp(event.time)}</time>
            </small>
          </div>
        </li>
      ))}
    </ol>
  )
}

export function EventsPage({ level, server }: { level?: EventRecord['level']; server?: string }) {
  const { snapshot } = useWorkspace()
  const navigate = useNavigate({ from: '/events' })
  const servers = [
    ...new Set([
      ...snapshot.servers.map(({ id }) => id),
      ...snapshot.events.flatMap((event) => (event.server ? [event.server] : [])),
      ...(server ? [server] : []),
    ]),
  ].sort()
  const events = snapshot.events.filter(
    (event) => (!level || event.level === level) && (!server || event.server === server),
  )
  return (
    <>
      <PageTitle title="Events" />
      <Panel
        title="Activity"
        icon={<Activity />}
        action={
          <div className="toolbar">
            <select
              aria-label="Event server"
              value={server ?? ''}
              onChange={(event) =>
                void navigate({ search: { level, server: event.target.value || undefined } })
              }
            >
              <option value="">All servers</option>
              {servers.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
            <select
              aria-label="Event severity"
              value={level ?? ''}
              onChange={(event) =>
                void navigate({
                  search: { server, level: (event.target.value || undefined) as typeof level },
                })
              }
            >
              <option value="">All severities</option>
              <option value="info">Information</option>
              <option value="warn">Warnings</option>
              <option value="error">Errors</option>
            </select>
          </div>
        }
      >
        {events.length || (!server && !level) ? (
          <EventList events={events} />
        ) : (
          <Empty>No events match these filters.</Empty>
        )}
      </Panel>
    </>
  )
}

export function JobProgress({ job }: { job: Job }) {
  if (!isActiveJob(job.state)) return null
  return (
    <div className="job-progress">
      <progress aria-label="Job progress" max={100} value={job.progress} />
      <small>{Math.round(job.progress)}%</small>
    </div>
  )
}

export function JobStatus({ job }: { job: Job }) {
  return (
    <div className="stack">
      <div className="toolbar">
        <Badge state={job.state} />
        <Link to="/jobs/$id" params={{ id: job.id }}>
          View job
        </Link>
      </div>
      <p role="status">{job.message}</p>
      <JobProgress job={job} />
    </div>
  )
}

export function StartupProgress({ id }: { id: string }) {
  const { snapshot } = useWorkspace()
  const job = snapshot.jobs.find(
    (job) => job.server === id && isActiveJob(job.state) && /^servers\.(start|restart)$/.test(job.action),
  )
  if (!job) return null
  return (
    <div className="startup-progress">
      <Link to="/jobs/$id" params={{ id: job.id }}>
        {job.message || 'Starting server'}
      </Link>
      <JobProgress job={job} />
    </div>
  )
}

export function JobList({ jobs }: { jobs: Job[] }) {
  if (!jobs.length) return <Empty>No jobs recorded.</Empty>
  return (
    <ul className="flat-list">
      {jobs.map((job) => (
        <li key={job.id}>
          <div>
            <Link to="/jobs/$id" params={{ id: job.id }}>
              {job.action}
            </Link>
            {job.server && <small> · {job.server}</small>}
            <small className="job-message">{job.message}</small>
          </div>
          <div className="job-state">
            <Badge state={job.state} />
            <JobProgress job={job} />
          </div>
        </li>
      ))}
    </ul>
  )
}

export function JobsPage() {
  const { snapshot } = useWorkspace()
  return (
    <>
      <PageTitle title="Jobs" />
      <Panel title="Job history" icon={<ListChecks />}>
        <JobList jobs={snapshot.jobs} />
      </Panel>
    </>
  )
}

function JobResult({ job }: { job: Job }) {
  const { action, result } = job
  let summary
  if (action === 'java.install' && typeof result === 'string') {
    summary = (
      <p>
        Java executable: <code>{result}</code>
      </p>
    )
  } else if (action === 'software.install') {
    const launch = launchSchema.safeParse(result)
    if (launch.success) {
      const { distribution, minecraftVersion } = launch.data
      summary = (
        <p>
          Installed {distribution ?? 'server software'}
          {minecraftVersion && ` for Minecraft ${minecraftVersion}`}.
        </p>
      )
    }
  } else if (
    action === 'backups.create' &&
    Array.isArray(result) &&
    result.length &&
    result.every((entry) => typeof entry?.destination === 'string' && typeof entry?.snapshot === 'string')
  ) {
    summary = (
      <ul>
        {result.map(({ destination, snapshot }) => (
          <li key={destination}>
            Snapshot <code>{snapshot}</code> saved to <strong>{destination}</strong>.
          </li>
        ))}
      </ul>
    )
  } else if (
    action === 'backups.restore' &&
    result &&
    typeof result === 'object' &&
    'id' in result &&
    typeof result.id === 'string'
  ) {
    summary = (
      <p>
        Restored to{' '}
        <Link to="/server/$id" params={{ id: result.id }}>
          {result.id}
        </Link>
        .
      </p>
    )
  }
  if (result === undefined) return null
  return (
    <div className="stack job-result">
      <h3>Result</h3>
      {summary ?? <p>{job.state === 'succeeded' ? 'Operation completed.' : job.message}</p>}
      <details>
        <summary>Raw JSON</summary>
        <pre>{JSON.stringify(result, null, 2)}</pre>
      </details>
    </div>
  )
}

export function JobPage({ id }: { id: string }) {
  const { client, snapshot } = useWorkspace()
  const query = useQuery('jobs.get', { id })
  const job = snapshot.jobs.find((record) => record.id === id) ?? query.data
  const [confirm, setConfirm] = useState(false)
  return (
    <>
      <Link className="quiet-link back-link" to="/jobs">
        ← All jobs
      </Link>
      <PageTitle title={job?.action ?? 'Job details'} description={id}>
        {job && isActiveJob(job.state) && <button onClick={() => setConfirm(true)}>Cancel job</button>}
      </PageTitle>
      <Panel title="Status" icon={<ListChecks />}>
        <div className="panel-body">
          <Failure>{query.error}</Failure>
          {job ? (
            <>
              <Badge state={job.state} />
              <p>{job.message}</p>
              <small>
                {timestamp(job.createdAt)}
                {job.server && ` · ${job.server}`}
              </small>
              <JobProgress job={job} />
              <JobResult job={job} />
            </>
          ) : (
            !query.error && <Loading />
          )}
        </div>
      </Panel>
      {confirm && (
        <Confirm
          title="Cancel job?"
          description="The runtime will cancel this operation only if it can do so safely."
          label="Request cancellation"
          onClose={() => setConfirm(false)}
          action={() => client.call('jobs.cancel', { id })}
        />
      )}
    </>
  )
}
