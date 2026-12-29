import { parse, stringify } from 'yaml'
import type { Instance, Snapshot } from '../common/index.ts'

export const sampledEvery = 5_000
export const historyLength = 60 * 60_000
export type Point = { time: number; cpu?: number; memory?: number; disk?: number }

export function finite(value?: number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

export function percent(value?: number, total?: number) {
  return finite(value) !== undefined && total && total > 0 ? (value! / total) * 100 : undefined
}

export function addSample(points: Point[], host: Snapshot['host'], time: number): Point[] {
  const last = points.at(-1)
  if (last && time >= last.time && time - last.time < sampledEvery) return points
  const recent = points.filter((point) => point.time >= time - historyLength && point.time < time)
  return [
    ...recent,
    {
      time,
      cpu: finite(host.cpu),
      memory: percent(host.memoryMB, host.totalMemoryMB),
      disk: percent(host.diskGB, host.totalDiskGB),
    },
  ]
}

export function historySpan(points: Point[]) {
  return Math.max(0, (points.at(-1)?.time ?? 0) - (points[0]?.time ?? 0))
}

export function chartPaths(points: Point[], metric: 'cpu' | 'memory' | 'disk') {
  const end = points.at(-1)?.time ?? 0
  const span = Math.max(historySpan(points), sampledEvery)
  const paths: string[][] = []
  let previous: Point | undefined
  for (const point of points) {
    const value = point[metric]
    if (value === undefined) {
      previous = undefined
      continue
    }
    if (!previous || point.time - previous.time > sampledEvery * 3) paths.push([])
    const x = Math.max(0, 400 - ((end - point.time) / span) * 400)
    const y = 70 - (Math.min(100, value) / 100) * 64
    paths.at(-1)!.push(`${x.toFixed(2)},${y.toFixed(2)}`)
    previous = point
  }
  return paths
}

export function parseObject(text: string): Record<string, unknown> {
  const value: unknown = parse(text, { maxAliasCount: 0 })
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw new Error('Expected a mapping of configuration keys and values.')
  }
  return value as Record<string, unknown>
}

export const yamlText = (value: unknown) => stringify(value, { lineWidth: 0 })
export const isUnauthorized = (error: unknown) =>
  error instanceof Error &&
  ('status' in error ? error.status === 401 : /\bunauthorized\b/i.test(error.message))
export function joinAddress(
  { domain, proxy }: Pick<Snapshot['config'], 'domain' | 'proxy'>,
  hostname?: string,
) {
  if (!hostname) return undefined
  const { minecraftPort } = proxy
  return `${hostname}.${domain}${minecraftPort === 25565 ? '' : `:${minecraftPort}`}`
}

export function publicJoinAddress({ hosted, config }: Pick<Snapshot, 'hosted' | 'config'>, server: Instance) {
  if (!hosted) return joinAddress(config, server.config.minecraft.hostname)
  if (hosted.status !== 'linked') return undefined
  const routes = hosted.routes.filter((route) => route.serverId === server.id)
  return (routes.find((route) => route.kind === 'paid') ?? routes[0])?.hostname
}

export function worldLabel(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 63).replace(/-$/, '')
}

export function attentionJobs({ jobs, servers }: Pick<Snapshot, 'jobs' | 'servers'>) {
  const latest = new Map<string, Snapshot['jobs'][number]>()
  for (const job of jobs) {
    if (!job.server) continue
    const group = job.action.startsWith('servers.')
      ? 'lifecycle'
      : job.action === 'backups.create'
        ? 'backup'
        : ''
    if (!group) continue
    const key = `${job.server}:${group}`
    const previous = latest.get(key)
    if (!previous || previous.createdAt < job.createdAt) latest.set(key, job)
  }
  return [...latest.values()].filter((job) => {
    const server = servers.find(({ id }) => id === job.server)
    return (
      server &&
      job.state === 'failed' &&
      (job.action === 'backups.create' ||
        (['servers.start', 'servers.restart'].includes(job.action) &&
          ['stopped', 'failed'].includes(server.status)))
    )
  })
}

export const joinPath = (path: string, name: string) => (path ? `${path}/${name}` : name)
export const parentPath = (path: string) => path.split('/').slice(0, -1).join('/')
export const timestamp = (value: string | number) =>
  new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
export const memorySize = (value?: number) =>
  finite(value) === undefined
    ? '—'
    : value! >= 1024
      ? `${+(value! / 1024).toFixed(1)} GiB`
      : `${Math.round(value!)} MiB`

export function duration(seconds: number) {
  if (finite(seconds) === undefined) return 'Unavailable'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 1) return '<1m'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h ${minutes % 60}m` : `${Math.floor(hours / 24)}d ${hours % 24}h`
}

export function playerTotal(servers: Snapshot['servers']) {
  const active = servers.filter((server) => server.status === 'running')
  const known = active.flatMap((server) => (server.players === undefined ? [] : [server.players]))
  if (active.length && !known.length) return '—'
  const count = known.reduce((sum, players) => sum + players, 0)
  return `${count}${known.length < active.length ? '+' : ''}`
}

export function lifecycle(status: Snapshot['servers'][number]['status']) {
  if (status === 'running') return ['stop', 'restart'] as const
  if (status === 'starting' || status === 'restarting') return ['stop'] as const
  return status === 'stopping' ? [] : (['start'] as const)
}

export const isActiveJob = (state: Snapshot['jobs'][number]['state']) =>
  state === 'queued' || state === 'running'

export function maintenanceBusy({ jobs, servers }: Pick<Snapshot, 'jobs' | 'servers'>) {
  const provisioning = ['java.install', 'software.install', 'servers.start', 'servers.restart']
  return (
    jobs.some((job) => provisioning.includes(job.action) && isActiveJob(job.state)) ||
    servers.some((server) => ['starting', 'restarting', 'stopping'].includes(server.status))
  )
}
