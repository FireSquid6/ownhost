import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { id as idSchema, type Action, type Args, type Config } from '../common'
import { gamePath } from './files-path'
import { liveSaves } from './backup-live'
import { restic, snapshotId, type Restic } from './backup-restic'
import { backupPath, recoverRestores, restoreBackup } from './backup-restore'
import { backupSchedule } from './backup-schedule'
import type { BackupHooks, Progress } from './contracts'

type Policy = Config['backups']
type Destination = { name: string; config: Config['backupDestinations'][string] }
const internalExcludes = ['**/.ownhost-*', '/ownhost.yaml', '/data/eula.txt']
const defaultConfigPaths = [
  'mods', 'config', 'defaultconfigs', 'server.properties', 'whitelist.json', 'ops.json',
  'banned-players.json', 'banned-ips.json', 'bukkit.yml', 'spigot.yml', 'paper.yml', 'purpur.yml',
]

function readId(value: unknown, label: string) {
  const id = idSchema.safeParse(value)
  if (!id.success) throw new Error(`Invalid ${label}`)
  return id.data
}

function readSnapshot(value: unknown) {
  if (typeof value !== 'string' || !/^[0-9a-f]{7,64}$/.test(value)) throw new Error('Invalid snapshot ID')
  return value
}

function requireServerRoot(root: string, id: string) {
  const servers = join(root, 'servers')
  const target = join(servers, id)
  if (!lstatSync(servers, { throwIfNoEntry: false })?.isDirectory() ||
      !lstatSync(target, { throwIfNoEntry: false })?.isDirectory()) throw new Error('Server directory unavailable')
  return target
}

function safeEntry(root: string, path: string) {
  let target = root
  const segments = path.split('/')
  for (const [index, segment] of segments.entries()) {
    target = join(target, segment)
    const stat = lstatSync(target, { throwIfNoEntry: false })
    if (!stat) return undefined
    if (stat.isDirectory()) continue
    if (index === segments.length - 1 && stat.isFile()) return stat
    throw new Error('Backup paths cannot traverse links, files or special entries')
  }
  return lstatSync(target)
}

function worldName(target: string, base: string) {
  const properties = `${base}/server.properties`
  const stat = safeEntry(target, properties)
  if (!stat?.isFile()) return 'world'
  if (stat.size > 1024 * 1024) throw new Error('server.properties is too large to discover the world name')
  const text = readFileSync(join(target, properties), 'latin1')
  const keys = [...text.matchAll(/^[ \t]*level-name[ \t]*(?:[=:][ \t]*|[ \t]+)([^\r\n]*)/gm)]
  const encoded = keys.at(-1)?.[1] ?? 'world'
  const escapes: Record<string, string> = { t: '\t', n: '\n', r: '\r', f: '\f' }
  const name = encoded.replace(/\\(?:u([a-f0-9]{4})|(.))/gi, (_, hex, char: string) =>
    hex ? String.fromCharCode(Number.parseInt(hex, 16)) : escapes[char] ?? char)
  if (!backupPath(name)) throw new Error('Configured world name is empty')
  return name
}

function selection(target: string, policy: Policy, base: string) {
  const explicit = policy.include.length > 0
  let candidates = policy.include
  if (!explicit) {
    const world = worldName(target, base)
    candidates = [world, `${world}_nether`, `${world}_the_end`, ...defaultConfigPaths].map(path => `${base}/${path}`)
  }
  const include = [...new Set(candidates)].filter(value => {
    const path = backupPath(value)
    if (!path || path === 'ownhost.yaml' || path === 'data/eula.txt') throw new Error('Backup include must name unmanaged content')
    if (safeEntry(target, path)) return true
    if (explicit) throw new Error(`Backup include does not exist: ${path}`)
    return false
  })
  const exclude = [...new Set([...policy.exclude, ...internalExcludes])]
  if (exclude.some(pattern => pattern.includes('\0') || !pattern)) throw new Error('Invalid backup exclude pattern')
  return { include, exclude }
}

function canonical(path: string): string {
  if (lstatSync(path, { throwIfNoEntry: false })) return realpathSync(path)
  return join(canonical(dirname(path)), relative(dirname(path), path))
}

function protectedLocation(root: string, path: string) {
  if (!path || path.includes('\0')) throw new Error('Invalid backup file reference')
  const servers = canonical(join(root, 'servers'))
  const location = canonical(resolve(root, path))
  if (location === servers || location.startsWith(`${servers}${sep}`)) {
    throw new Error('Backup repositories and secret files must be outside the servers directory')
  }
}

function installation(root: string) {
  const directory = join(root, '.ownhost-backups')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  if (!lstatSync(directory).isDirectory()) throw new Error('Invalid backup state directory')
  const file = join(directory, 'namespace')
  if (!lstatSync(file, { throwIfNoEntry: false })) writeFileSync(file, randomUUID(), { flag: 'wx', mode: 0o600 })
  if (!lstatSync(file).isFile()) throw new Error('Invalid backup namespace file')
  const namespace = readFileSync(file, 'utf8')
  if (!/^[0-9a-f-]{36}$/.test(namespace)) throw new Error('Invalid backup namespace')
  return { directory, namespace }
}

function failure(error: unknown) {
  if (error instanceof DOMException && error.name === 'AbortError') return new Error('Backup operation cancelled')
  if (error instanceof Error && !('code' in error) && !(error instanceof SyntaxError)) return error
  return new Error('Backup file or repository access failed', { cause: error })
}

export function backups(hooks: BackupHooks) {
  const root = resolve(hooks.root)
  const { directory, namespace } = installation(root)
  const live = liveSaves(hooks, directory)
  const schedule = backupSchedule(hooks)
  const shutdown = new AbortController()
  recoverRestores(hooks)
  const tick = () => {
    try {
      schedule.tick()
      for (const { id } of hooks.servers()) {
        void live.recover(id).catch(() => hooks.event('error', 'Could not recover backup save state', id))
      }
    } catch {
      hooks.event('error', 'Could not refresh backup schedules')
    }
  }
  queueMicrotask(() => { if (!shutdown.signal.aborted) tick() })
  const timer = setInterval(tick, 1000)
  timer.unref()

  function context(args: Args) {
    const id = readId(args.id, 'server ID')
    const config = hooks.config()
    const server = hooks.servers().find(instance => instance.id === id)
    if (!server) throw new Error('Server not found')
    const target = requireServerRoot(root, id)
    const policy = { ...config.backups, ...server.config.backups }
    const preview = () => selection(target, policy, policy.include.length ? 'data' : gamePath(target, hooks.processes.runningConfig?.(id) ?? server.config).join('/'))
    return { id, target, policy, config, preview }
  }

  function destinations(config: Config, policy: Policy, args: Args, single = false): Destination[] {
    const names = args.destination === undefined ? [...new Set(policy.destinations)] : [readId(args.destination, 'destination')]
    if (single && args.destination === undefined) throw new Error('Backup destination is required')
    return names.map(name => {
      if (!Object.hasOwn(config.backupDestinations, name)) throw new Error(`Unknown backup destination: ${name}`)
      return { name, config: config.backupDestinations[name]! }
    })
  }

  function open(id: string, destination: Destination) {
    const { config } = destination
    if (config.type === 'local' && config.path) protectedLocation(root, config.path)
    if (config.credentialsFile) protectedLocation(root, config.credentialsFile)
    protectedLocation(root, config.passwordFile)
    return restic(root, config, `ownhost:${namespace}:${id}`)
  }

  async function owned(repo: Restic, args: Args, signal: AbortSignal) {
    const requested = readSnapshot(args.snapshot)
    const matching = (await repo.list(signal)).filter(snapshot => snapshotId.test(snapshot.id) && snapshot.id.startsWith(requested))
    if (matching.length !== 1) throw new Error(matching.length ? 'Ambiguous snapshot ID' : 'Snapshot not found for this server')
    return matching[0]!.id
  }

  async function create(id: string, target: string, policy: Policy, receivers: Destination[], progress: Progress, preview: () => ReturnType<typeof selection>) {
    if (!receivers.length) throw new Error('No backup destinations configured')
    const transfer: { name: string; repo: Restic }[] = []
    const errors: string[] = []
    const results: { destination: string; snapshot: string }[] = []
    const recordError = (name: string, error: unknown) => {
      const message = `Backup to ${name}: ${failure(error).message}`
      errors.push(message)
      hooks.event('error', message, id)
    }
    for (const destination of receivers) {
      progress.signal.throwIfAborted()
      progress.update(0, `Preparing ${destination.name}`)
      try {
        const repo = await open(id, destination)
        await repo.initialize(progress.signal)
        transfer.push({ name: destination.name, repo })
      } catch (error) {
        progress.signal.throwIfAborted()
        recordError(destination.name, error)
      }
    }
    if (transfer.length) await live.run(id, policy.timeoutSeconds, progress.signal, async signal => {
      const { include, exclude } = preview()
      if (!include.length) throw new Error('No backup content found; check the effective include paths')
      for (const [index, { name, repo }] of transfer.entries()) {
        signal.throwIfAborted()
        const update = (fraction: number) => {
          progress.update((index + fraction) * 100 / transfer.length, `Backing up to ${name}`)
        }
        update(0)
        try {
          const snapshot = await repo.backup(target, include, exclude, false, signal, update)
          results.push({ destination: name, snapshot })
          update(1)
        } catch (error) {
          signal.throwIfAborted()
          recordError(name, error)
        }
      }
    })
    if (errors.length) {
      const completed = results.map(result => result.destination).join(', ')
      throw new Error(`${completed ? `Completed: ${completed}. ` : ''}${errors.join('; ')}`)
    }
    return results
  }

  async function prune(id: string, policy: Policy, receivers: Destination[], progress: Progress) {
    if (!receivers.length) throw new Error('No backup destinations configured')
    const errors: string[] = []
    for (const [index, destination] of receivers.entries()) {
      progress.signal.throwIfAborted()
      progress.update(index * 100 / receivers.length, `Pruning ${destination.name}`)
      try {
        const repo = await open(id, destination)
        await repo.prune(policy.retention, progress.signal)
      } catch (error) {
        progress.signal.throwIfAborted()
        const message = `Prune ${destination.name}: ${failure(error).message}`
        errors.push(message)
        hooks.event('error', message, id)
      }
    }
    if (errors.length) throw new Error(errors.join('; '))
  }

  return {
    async call(action: Action, args: Args, input?: Progress): Promise<unknown> {
      const signal = input?.signal ?? shutdown.signal
      const progress: Progress = { signal, update: (percent, message) => input?.update(percent, message) }
      try {
        shutdown.signal.throwIfAborted()
        signal.throwIfAborted()
        const { id, target, policy, config, preview } = context(args)
        if (action === 'backups.preview') return preview()
        if (action === 'backups.create') return await create(id, target, policy, destinations(config, policy, args), progress, preview)
        if (action === 'backups.prune') return await prune(id, policy, destinations(config, policy, args), progress)
        if (action === 'backups.list') {
          const records = await Promise.all(destinations(config, policy, args).map(async destination => {
            const repo = await open(id, destination)
            const snapshots = await repo.list(signal)
            return snapshots.map(snapshot => ({ ...snapshot, destination: destination.name }))
          }))
          return records.flat().sort((first, second) => Date.parse(second.time) - Date.parse(first.time))
        }
        if (!['backups.browse', 'backups.pin', 'backups.unpin', 'backups.restore'].includes(action)) throw new Error('Unknown backup action')
        if (action === 'backups.restore' && args.yes !== true) throw new Error('Restore requires explicit confirmation')
        const [destination] = destinations(config, policy, args, true)
        const repo = await open(id, destination!)
        const snapshot = await owned(repo, args, signal)
        if (action === 'backups.pin' || action === 'backups.unpin') {
          return await repo.pin(snapshot, action === 'backups.pin', signal)
        }
        const path = backupPath(args.path === undefined ? '' : args.path)
        if (action === 'backups.browse') {
          const nodes = await repo.browse(snapshot, signal)
          return path ? nodes.filter(node => node.path === path || node.path.startsWith(`${path}/`)) : nodes
        }
        const newId = args.newId === undefined ? undefined : readId(args.newId, 'new server ID')
        const template = args.template === undefined ? undefined : readId(args.template, 'template ID')
        if (template && !newId) throw new Error('Template selection requires a new server ID')
        if (newId === id) throw new Error('Clone ID must differ from the source server ID')
        return await restoreBackup(hooks, repo, { id, target, snapshot, path, newId, template }, progress)
      } catch (error) { throw failure(error) }
    },
    async download(args: Args): Promise<Response> {
      try {
        shutdown.signal.throwIfAborted()
        const { id, policy, config } = context(args)
        const [destination] = destinations(config, policy, args, true)
        const repo = await open(id, destination!)
        const snapshot = await owned(repo, args, shutdown.signal)
        const path = backupPath(args.path === undefined ? '' : args.path)
        const node = path && (await repo.browse(snapshot, shutdown.signal)).find(entry => entry.path === path)
        if (path && (!node || (node.type !== 'file' && node.type !== 'dir'))) throw new Error('Snapshot path is not a file or directory')
        return await repo.download(snapshot, path, Boolean(node && node.type === 'file'), shutdown.signal)
      } catch (error) { throw failure(error) }
    },
    next: schedule.next,
    stop() {
      clearInterval(timer)
      shutdown.abort(new Error('Backup service is stopping'))
    },
  }
}