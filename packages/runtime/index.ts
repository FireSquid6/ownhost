import { Database } from 'bun:sqlite'
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import {
  configSchema,
  id,
  javaVersion,
  softwareSchema,
  message,
  type Action,
  type Args,
  type Snapshot,
} from '../common'
import { connect } from '../proxy'
import { render } from '../web/terminal-server'
import { auth } from './auth'
import { backups } from './backups'
import { recoverRestores } from './backup-restore'
import { atomicYaml, catalog } from './config'
import type { Hooks, Processes } from './contracts'
import { files } from './files'
import { hosted as hostedNetwork } from './hosted'
import { jobs, historyStore } from './jobs'
import { live, listeners } from './listeners'
import { processes } from './processes'
import { pairProxy, prepareProxy } from './pairing'
import { telemetry } from './telemetry'
import { cacheInfo, clearCache } from './download'
import { ensureJava, listJava, removeJava } from './java'
import { searchPacks } from './modrinth'
import { javaUsers, provision, recoverInstalls } from './provision'
import type { Services } from './api'

function database(root: string) {
  const db = new Database(join(root, 'ownhost.sqlite'), { create: true, strict: true })
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;')
  return db
}
export async function init(directory: string, email: string, password: string, accepted: boolean) {
  if (accepted !== true) throw Error('Explicit acceptance of the Minecraft EULA is required')
  const root = resolve(directory)
  mkdirSync(root, { recursive: true, mode: 0o700 })
  if (!lstatSync(root).isDirectory() || readdirSync(root).length)
    throw Error('Initialize in an empty directory')
  chmodSync(root, 0o700)
  // Only one initializer may claim the empty root, even across simultaneous invocations.
  writeFileSync(join(root, 'ownhost.sqlite'), '', { flag: 'wx', mode: 0o600 })
  try {
    using db = database(root)
    const users = auth(db)
    historyStore(db)
    await users.first(email, password)
    for (const name of ['servers', 'templates']) mkdirSync(join(root, name), { mode: 0o700 })
    atomicYaml(join(root, 'config.yaml'), configSchema.parse({ eulaAccepted: true }))
  } catch (error) {
    for (const file of ['ownhost.sqlite', 'ownhost.sqlite-shm', 'ownhost.sqlite-wal'])
      rmSync(join(root, file), { force: true })
    throw error
  }
}

function lease(root: string) {
  if (!existsSync(join(root, 'config.yaml')) || !existsSync(join(root, 'ownhost.sqlite')))
    throw Error('Run ownhost init first')
  const stat = lstatSync(root)
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0)
    throw Error('Ownhost data root must be a private directory owned by this user (chmod 700)')
  // A second SQLite file holds a crash-safe cross-process lock without blocking application writes.
  const lock = new Database(join(root, '.runtime.lock'))
  try {
    lock.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE')
  } catch {
    lock.close()
    throw Error('Runtime already active for this data root')
  }
  return lock
}
export async function run(directory: string, page?: string) {
  const root = resolve(directory)
  const html = page ?? (await import('./page')).default
  const lock = lease(root)
  try {
    const db = database(root)
    try {
      return await serve(root, html, db, () => {
        db.close()
        lock.close()
      })
    } catch (error) {
      db.close()
      throw error
    }
  } catch (error) {
    lock.close()
    throw error
  }
}

async function serve(root: string, html: string, db: Database, close: () => void) {
  const store = historyStore(db)
  const users = auth(db)
  const events = live()
  const queue = jobs(store, events.change)
  recoverRestores({ root, event: queue.event })
  recoverInstalls(root)
  const registry = catalog(root)
  const metrics = telemetry(root)
  const { config } = registry
  let connected = false,
    closing = false
  let manager: Processes
  const hooks: Hooks = {
    root,
    config,
    event: queue.event,
    change: events.change,
    log: events.log,
    servers: () =>
      Array.from(registry.servers, ([id, config]) => {
        const state = manager.state(id)
        return { id, config, ...state, ...(state.status === 'running' ? metrics.usage.get(id) : {}) }
      }),
  }
  manager = processes(hooks)
  const reservations = new Set<string>()
  function reserve(...ids: string[]) {
    for (const key of ids) if (reservations.has(key)) throw Error(`Operation in progress: ${key}`)
    ids.forEach((key) => reservations.add(key))
    return () => ids.forEach((key) => reservations.delete(key))
  }
  function checkIdle(key: string) {
    if (queue.active(key) || !['stopped', 'failed'].includes(manager.state(key).status))
      throw Error('Stop the server and finish its jobs first')
  }
  async function apply(key: string, template: boolean, value: unknown) {
    if (!template) {
      const existing = registry.get(key)
      if ((value as { minecraft?: { port?: number } })?.minecraft?.port !== existing.minecraft.port)
        checkIdle(key)
    }
    await registry.apply(key, template, value)
  }
  const fs = files({ ...hooks, apply, runningConfig: manager.runningConfig })
  let proxyVersion: string | undefined
  let proxyWarning: string | undefined
  const network = {
    ...hooks,
    status(value: boolean, version?: string, warning?: string) {
      connected = value
      proxyVersion = version
      proxyWarning = warning
      events.change()
    },
  }
  let tunnel: Awaited<ReturnType<typeof connect>> | undefined
  const listenerConfig = config()
  let hosted: ReturnType<typeof hostedNetwork>
  function transportKey(value: typeof listenerConfig) {
    const { domain, adminLabel, admin, tls, proxy } = value
    return JSON.stringify({ domain, adminLabel, admin, tls, proxy: { ...proxy, exposeAdmin: undefined } })
  }
  async function global(value: unknown) {
    if (reservations.size) throw Error('Finish pending changes before editing global settings')
    const release = reserve(':global')
    const previous = config()
    try {
      const next = configSchema.parse(value)
      if (next.proxy.enabled && hosted.status()) throw Error('Unlink hosted networking before enabling BYO proxy')
      const restart =
        JSON.stringify(next.admin) !== JSON.stringify(listenerConfig.admin) ||
        (listenerConfig.admin.tls && JSON.stringify(next.tls) !== JSON.stringify(listenerConfig.tls))
      if (restart && next.proxy.enabled)
        throw Error('Disable the proxy, apply listener changes and restart before enabling the proxy')
      registry.global(next)
      if (tunnel && transportKey(previous) === transportKey(next)) {
        if (!next.proxy.exposeAdmin) tunnel.revokeAdmin()
      } else if (!hosted.status()) {
        tunnel?.stop()
        connected = false
        try {
          tunnel = await connect(network)
        } catch (error) {
          registry.global(previous)
          tunnel = await connect(network)
          throw error
        }
      }
      events.change()
      if (restart) queue.event('warn', 'Restart Ownhost to apply admin listener changes')
      return next
    } finally {
      release()
    }
  }
  let backup: ReturnType<typeof backups>
  function submit(action: Action, args: Args, scheduled = false) {
    const key = id.parse(args.id)
    registry.get(key)
    if (reservations.has(key) || reservations.has(':global'))
      throw Error('A conflicting operation is in progress')
    const changesLifecycle = action.startsWith('servers.')
    if (changesLifecycle && action !== 'servers.stop') checkProvisioning()
    if (action === 'backups.restore' && args.template && reservations.has(id.parse(args.template)))
      throw Error('Template busy')
    if (queue.active(key, 'backups.create') && (action === 'backups.create' || changesLifecycle))
      throw Error('Backup already pending')
    if (action === 'backups.create' && transitioning(key)) throw Error('Server is changing state')
    let release = () => {}
    if (action === 'backups.restore') {
      if (args.yes !== true) throw Error('Restore requires confirmation')
      if (args.newId === undefined) checkIdle(key)
      release = reserve(key, ...(args.newId === undefined ? [] : [id.parse(args.newId), ':catalog']))
    }
    return queue.submit(
      action,
      key,
      async (progress) => {
        switch (action) {
          case 'servers.start':
            return manager.start(key, progress)
          case 'servers.stop':
            return manager.stop(key)
          case 'servers.restart':
            await manager.stop(key)
            return manager.start(key, progress)
          default: {
            const result = await backup.call(action, args, progress)
            if (scheduled && !closing)
              queue.submit('backups.prune', key, (p) => backup.call('backups.prune', args, p), true)
            return result
          }
        }
      },
      scheduled,
      release,
    )
  }
  const scheduled = new Set<string>()
  function transitioning(key: string) {
    return ['starting', 'restarting', 'stopping'].includes(manager.state(key).status)
  }
  function catchUp() {
    for (const key of scheduled) {
      if (closing || transitioning(key) || reservations.has(key) || reservations.has(':global')) continue
      scheduled.delete(key)
      if (!registry.servers.has(key) || queue.active(key, 'backups.create')) continue
      try {
        submit('backups.create', { id: key }, true)
      } catch (error) {
        queue.event('error', message(error), key)
      }
    }
  }
  function overview(): Snapshot {
    const hostedStatus = hosted.status()
    const relayConnected = hostedStatus ? hosted.connected() : connected
    const proxy = relayConnected ? 'connected' : 'disconnected'
    const settings = config()
    return {
      hosted: hostedStatus,
      config: settings,
      servers: hooks.servers(),
      templates: registry.templates(),
      events: store.events(),
      jobs: store.recent(),
      host: { ...metrics.host(hostedStatus || settings.proxy.enabled ? proxy : 'disabled'), proxyVersion, proxyWarning },
      nextBackups: backup.next(),
    }
  }
  async function scoped<T>(args: Args, work: () => Promise<T>, catalogEdit = false) {
    if (closing || reservations.has(':global')) throw Error('Runtime busy')
    const key = id.parse(args.id)
    const release = reserve(key, ...(catalogEdit ? [':catalog'] : []))
    try {
      const result = await work()
      events.change()
      return result
    } finally {
      release()
    }
  }
  function checkProvisioning() {
    if (reservations.has(':maintenance')) throw Error('Java or cache maintenance in progress')
  }
  function maintenance(major?: number, update = false) {
    if (queue.provisioning() || [...registry.servers.keys()].some(transitioning))
      throw Error('Wait for active downloads and launches to finish')
    if (major && javaUsers(registry, manager, update).has(major)) throw Error(`Java ${major} is in use`)
    return reserve(':maintenance')
  }
  const services: Services = {
    auth: users,
    overview,
    upload: (args, body) => scoped(args, () => fs.upload(args, body)),
    download: (args) => (args.snapshot === undefined ? fs.download(args) : backup.download(args)),
    async call(user, action, args) {
      if (closing) throw Error('Runtime shutting down')
      switch (action) {
        case 'overview':
          return overview()
        case 'java.list': {
          const entries = await listJava(root, z.boolean().parse(args.check ?? false))
          const users = javaUsers(registry, manager)
          return entries.map((entry) => ({ ...entry, users: [...(users.get(entry.major) ?? [])] }))
        }
        case 'java.install': {
          const major = javaVersion.parse(args.major)
          const update = z.boolean().parse(args.update ?? false)
          checkProvisioning()
          const release = update ? maintenance(major, true) : reserve(`:java:${major}`)
          return queue.submit(action, undefined, (p) => ensureJava(root, major, p, update), false, release)
        }
        case 'cache.info':
          return cacheInfo(root)
        case 'java.remove':
        case 'cache.clear': {
          const major = action === 'java.remove' ? javaVersion.parse(args.major) : undefined
          const release = maintenance(major)
          try {
            if (major) await removeJava(root, major)
            else await clearCache(root)
            events.change()
            return
          } finally {
            release()
          }
        }
        case 'modrinth.search':
          return searchPacks(
            z
              .string()
              .max(256)
              .parse(args.query ?? ''),
          )
        case 'software.install': {
          checkProvisioning()
          const key = id.parse(args.id)
          const template = z.boolean().parse(args.template ?? false)
          const software = softwareSchema.parse(args.software)
          if (reservations.has(':global') || reservations.has(':catalog')) throw Error('Catalog busy')
          if (!template) checkIdle(key)
          const release = reserve(key)
          return queue.submit(
            action,
            key,
            (p) => provision(root, registry, key, template, software, p),
            false,
            release,
          )
        }
        case 'proxy.prepare':
          return prepareProxy(root, args)
        case 'proxy.pair': {
          if (hosted.status()) throw Error('Unlink hosted networking before pairing a BYO proxy')
          const { details, proxy } = pairProxy(root, args.pairing)
          await global({ ...config(), domain: details.domain, proxy })
          return details
        }
        case 'hosted.start': {
          if (reservations.size) throw Error('Finish pending changes before linking hosted networking')
          if (config().proxy.enabled) throw Error('Disable BYO proxy forwarding before linking hosted networking')
          const release = reserve(':global')
          try {
            return await hosted.start(args.name)
          } finally {
            release()
          }
        }
        case 'hosted.refresh':
          return hosted.refresh()
        case 'hosted.cancel':
          return hosted.cancel()
        case 'hosted.unlink':
          return hosted.unlink()
        case 'hosted.publish':
        case 'hosted.unpublish':
        case 'hosted.delete-free': {
          const key = id.parse(args.id)
          const operation = action === 'hosted.publish' ? 'publish' : action === 'hosted.unpublish' ? 'unpublish' : 'delete-free'
          return scoped(args, () => {
            registry.get(key)
            return hosted.mutate(operation, key, args.world)
          })
        }
        case 'config.get':
          return config()
        case 'config.apply':
          return global(args.config)
        case 'servers.get':
          return registry.get(id.parse(args.id))
        case 'templates.get':
          return registry.template(id.parse(args.id))
        case 'servers.start':
        case 'servers.stop':
        case 'servers.restart':
        case 'backups.create':
        case 'backups.restore':
        case 'backups.prune':
          return submit(action, args)
        case 'jobs.get':
          return store.get(z.string().parse(args.id))
        case 'jobs.cancel':
          return queue.cancel(z.string().parse(args.id))
        case 'console.send':
          manager.send(id.parse(args.id), z.string().parse(args.command))
          return
        case 'console.logs': {
          const lines = manager.logs(id.parse(args.id))
          return args.render === 'webterm'
            ? render(
                lines,
                z
                  .int()
                  .min(1)
                  .max(1024)
                  .parse(args.cols ?? 120),
              )
            : lines
        }
      }
      if (/^(tokens|sessions|users)\./.test(action)) {
        const result = await users.call(user, action, args)
        endpoints.verify()
        return result
      }
      if (action.startsWith('backups.')) return backup.call(action, args)
      return scoped(
        args,
        async () => {
          const key = id.parse(args.id)
          switch (action) {
            case 'servers.create':
              if (args.template && args.template !== key && reservations.has(id.parse(args.template)))
                throw Error('Template busy')
              return registry.addServer(args)
            case 'templates.create':
              return registry.addTemplate(key, args.config)
            case 'templates.apply':
            case 'servers.apply':
              return apply(key, action === 'templates.apply', args.config)
            case 'servers.delete':
            case 'templates.delete': {
              if (args.yes !== true) throw Error('Deletion requires confirmation')
              if (action === 'servers.delete') {
                if (hosted.hasRoute(key)) throw Error('Unpublish hosted addresses before deleting this server')
                checkIdle(key)
                store.clearSchedule(key)
              }
              return registry.remove(key, action === 'templates.delete')
            }
            default:
              return fs.call(action, args)
          }
        },
        action.startsWith('servers.') || action.startsWith('templates.'),
      )
    },
  }
  const endpoints = listeners(root, listenerConfig, services, events, html, (error) =>
    queue.event('error', error),
  )
  try {
    backup = backups({
      ...hooks,
      processes: manager,
      lastSchedule: store.lastSchedule,
      setLastSchedule: store.setLastSchedule,
      clone: registry.clone,
      enqueue(key) {
        scheduled.add(key)
      },
    })
  } catch (error) {
    await endpoints.stop()
    throw error
  }
  try {
    hosted = hostedNetwork({
      root,
      adminPort: listenerConfig.admin.port,
      runningMinecraft(key) {
        if (registry.servers.has(key) && manager.state(key).status === 'running') {
          return manager.runningConfig?.(key)?.minecraft
        }
      },
      change: events.change,
    })
  } catch (error) {
    backup.stop()
    await endpoints.stop()
    throw error
  }
  try {
    if (!hosted.status()) tunnel = await connect(network)
  } catch (error) {
    queue.event('error', `Proxy unavailable: ${message(error)}`)
  }
  for (const [id, state] of registry.servers) if (state.autostart) submit('servers.start', { id })
  const timer = setInterval(() => {
    catchUp()
    const pids = new Map<string, number>()
    for (const id of registry.servers.keys()) {
      const pid = manager.pid?.(id)
      if (pid) pids.set(id, pid)
    }
    void metrics.sample(pids).then(events.change, (error) => queue.event('warn', message(error)))
  }, 5000)
  return {
    async stop() {
      if (closing) return
      closing = true
      clearInterval(timer)
      hosted.stop()
      tunnel?.stop()
      backup.stop()
      try {
        try {
          await endpoints.stop()
          await queue.stop()
        } finally {
          await manager.shutdown()
        }
      } finally {
        close()
      }
    },
  }
}
