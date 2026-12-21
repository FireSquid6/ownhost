import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { launchDirectory, substitute } from './process-launch'
import { createServer } from 'node:net'
import { createSecureContext } from 'node:tls'
import { CronExpressionParser } from 'cron-parser'
import { backupPath } from './backup-restore'
import { parse, stringify } from 'yaml'
import { parts, resolveEntry, requireDirectory } from './files-path'
import { z } from 'zod'
import {
  configSchema,
  serverSchema,
  id,
  label,
  port,
  message,
  type ServerConfig,
  type Config,
  type Args,
} from '../common'

const templateSchema = serverSchema.omit({ name: true, autostart: true, minecraft: true, http: true })
const createSchema = z.strictObject({
  id,
  template: id.optional(),
  name: z.string().optional(),
  memoryMB: z.int().positive().optional(),
  hostname: label.optional(),
  port: port.optional(),
})

export function atomicYaml(path: string, value: unknown) {
  const tmp = `${path}.${crypto.randomUUID()}.tmp`
  try {
    writeFileSync(tmp, stringify(value), { flag: 'wx', mode: 0o600 })
    renameSync(tmp, path)
  } finally {
    rmSync(tmp, { force: true })
  }
}
function read<T>(path: string, schema: z.ZodType<T>): T {
  try {
    if (!lstatSync(path).isFile()) throw Error('Expected a regular configuration file')
    return schema.parse(parse(readFileSync(path, 'utf8'), { maxAliasCount: 0 }))
  } catch (error) {
    throw Error(`${path}: ${message(error)}`)
  }
}
function validateBackup(value: Config['backups'], config: Config) {
  if (value.schedule !== null) {
    if (!value.schedule.trim()) throw Error('Empty backup schedule')
    CronExpressionParser.parse(value.schedule, { tz: 'UTC' }).next()
  }
  for (const entry of value.include) if (!backupPath(entry)) throw Error('Invalid backup inclusion path')
  if (value.exclude.some((pattern) => !pattern || pattern.includes('\0')))
    throw Error('Invalid backup exclusion')
  for (const name of value.destinations)
    if (!Object.hasOwn(config.backupDestinations, name)) throw Error(`Unknown backup destination: ${name}`)
  if (new Set(value.destinations).size !== value.destinations.length)
    throw Error('Duplicate backup destination')
}
export function certificatePair(root: string, paths: NonNullable<Config['tls']>) {
  const pair = {
    key: readFileSync(resolve(root, paths.keyFile)),
    cert: readFileSync(resolve(root, paths.certFile)),
  }
  createSecureContext(pair)
  return pair
}
function validate(root: string, config: Config, servers: Map<string, ServerConfig>) {
  if (config.ports.min > config.ports.max) throw Error('Invalid port range')
  if (config.domain.length > 253 || config.domain.split('.').some((part) => !label.safeParse(part).success))
    throw Error('Invalid base domain')
  if (config.proxy.exposeAdmin && (!config.admin.tls || config.admin.host !== '127.0.0.1'))
    throw Error('Public administration requires HTTPS on 127.0.0.1')
  if (config.proxy.enabled && (!config.proxy.host || !config.proxy.keyFile || !config.proxy.hostKey))
    throw Error('Missing proxy connection details')
  if (config.admin.tls && !config.tls) throw Error('Missing TLS certificate and key')
  if (config.tls) certificatePair(root, config.tls)
  for (const [name, dest] of Object.entries(config.backupDestinations)) {
    if (dest.type === 'local') {
      if (!dest.path) throw Error(`Missing path for local destination: ${name}`)
      continue
    }
    const url = URL.parse(dest.endpoint ?? '')
    if (
      !url ||
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.hash ||
      url.search
    )
      throw Error(`Invalid S3 endpoint: ${name}`)
    if (!dest.bucket || !dest.credentialsFile) throw Error(`Incomplete S3 destination: ${name}`)
  }
  validateBackup(config.backups, config)
  const names = new Set<string>(),
    http = new Set([config.adminLabel]),
    ports = new Set([config.admin.port])
  for (const [key, server] of servers) {
    const { hostname, port } = server.minecraft
    if (ports.has(port)) throw Error(`${key}: port ${port} is already assigned`)
    ports.add(port)
    if (hostname && names.has(hostname)) throw Error(`${key}: duplicate Minecraft hostname ${hostname}`)
    if (hostname) names.add(hostname)
    for (const route of server.http) {
      if (http.has(route.hostname) || route.port === config.admin.port)
        throw Error(`${key}: reserved or duplicate HTTP route ${route.hostname}`)
      http.add(route.hostname)
    }
    validateBackup({ ...config.backups, ...server.backups }, config)
  }
}
function available(port: number) {
  return new Promise<boolean>((resolve) => {
    const probe = createServer()
    probe.once('error', () => resolve(false))
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
  })
}

async function copyLauncher(source: string, target: string, config: ServerConfig) {
  const { launch } = config
  if (launch.mode === 'custom') return
  const cwd = launchDirectory(source, config)
  const entry = launch.mode === 'jar' ? launch.jar : launch.argsFile
  const files = ['libraries']
  if (entry && !entry.startsWith('libraries/')) files.push(substitute(entry, source, config))
  for (const name of files) {
    const path = relative(source, resolve(cwd, name)).split(sep).join('/')
    const segments = parts(path)
    const file = resolveEntry(source, segments)
    if (!file.stat || (name !== 'libraries' && !file.stat.isFile())) continue
    await cp(file.path, join(target, ...segments), { recursive: true, verbatimSymlinks: true })
  }
}

export function catalog(root: string) {
  const path = join(root, 'config.yaml')
  for (const name of ['servers', 'templates'])
    if (!lstatSync(join(root, name)).isDirectory()) throw Error(`Invalid ${name} directory`)
  let config = read(path, configSchema)
  const servers = new Map<string, ServerConfig>()
  const folder = (key: string, template = false) =>
    join(root, template ? 'templates' : 'servers', id.parse(key))
  const entries = (template: boolean) =>
    readdirSync(join(root, template ? 'templates' : 'servers'), { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => id.parse(e.name))
  for (const key of entries(false)) servers.set(key, read(join(folder(key), 'ownhost.yaml'), serverSchema))
  validate(root, config, servers)
  function templateDefaults(value: unknown) {
    const defaults = templateSchema.parse(value)
    validateBackup({ ...config.backups, ...defaults.backups }, config)
    return defaults
  }
  function get(key: string) {
    const server = servers.get(id.parse(key))
    if (!server) throw Error(`No server ${key}`)
    return server
  }
  function template(key: string) {
    const dir = folder(key, true)
    if (!lstatSync(dir).isDirectory()) throw Error('Invalid template')
    return read(join(dir, 'template.yaml'), templateSchema)
  }
  function check(key: string, value: unknown) {
    const candidate = serverSchema.parse(value)
    validate(root, config, new Map(servers).set(key, candidate))
    return candidate
  }
  async function choosePort(requested?: number) {
    const taken = new Set([config.admin.port, ...Array.from(servers.values(), (s) => s.minecraft.port)])
    for (let p = requested ?? config.ports.min; p <= (requested ?? config.ports.max); p++)
      if (!taken.has(p) && (await available(p))) return p
    throw Error(requested ? `Port ${requested} unavailable` : 'No available Minecraft ports')
  }
  async function publish(key: string, isTemplate: boolean, stage: (dir: string) => Promise<void>) {
    const target = folder(key, isTemplate)
    if (existsSync(target)) throw Error(`${key} already exists`)
    const temp = await mkdtemp(join(root, '.creating-'))
    try {
      await stage(temp)
      if (existsSync(target)) throw Error(`${key} already exists`)
      renameSync(temp, target)
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  }
  async function create(
    key: string,
    source: string | undefined,
    isTemplate: boolean,
    args: Partial<z.infer<typeof createSchema>>,
    prepare?: (dir: string) => Promise<void>,
  ) {
    const defaults = !source ? templateDefaults({}) : isTemplate ? template(source) : get(source)
    const { name, hostname, memoryMB } = args
    const state = check(key, {
      ...defaults,
      name: name ?? key,
      memoryMB: memoryMB ?? defaults.memoryMB,
      autostart: false,
      minecraft: { port: await choosePort(args.port), hostname },
      http: [],
    })
    await publish(key, false, async (temp) => {
      const data = join(temp, 'data')
      mkdirSync(data)
      if (source) {
        const src = join(folder(source, isTemplate), 'data')
        requireDirectory(src)
        if (isTemplate) await cp(src, data, { recursive: true, verbatimSymlinks: true })
        else await copyLauncher(src, data, get(source))
      }
      await prepare?.(temp)
      requireDirectory(data)
      const eula = join(temp, 'data', 'eula.txt')
      rmSync(eula, { force: true })
      writeFileSync(eula, 'eula=true\n', { flag: 'wx' })
      atomicYaml(join(temp, 'ownhost.yaml'), state)
    })
    servers.set(key, state)
    return state
  }
  return {
    config: () => config,
    servers,
    get,
    template,
    templates: () => entries(true),
    global(value: unknown) {
      const candidate = configSchema.parse(value)
      validate(root, candidate, servers)
      atomicYaml(path, candidate)
      config = candidate
      return config
    },
    async apply(key: string, isTemplate: boolean, value: unknown) {
      if (isTemplate) {
        template(key)
        atomicYaml(join(folder(key, true), 'template.yaml'), templateDefaults(value))
        return
      }
      const existing = get(key)
      const requested = serverSchema.parse(value)
      if (requested.minecraft.port !== existing.minecraft.port) await choosePort(requested.minecraft.port)
      const next = check(key, requested)
      atomicYaml(join(folder(key), 'ownhost.yaml'), next)
      servers.set(key, next)
    },
    async addTemplate(key: string, value: unknown) {
      await publish(key, true, async (temp) => {
        mkdirSync(join(temp, 'data'))
        atomicYaml(join(temp, 'template.yaml'), templateDefaults(value ?? {}))
      })
      return template(key)
    },
    addServer(input: Args) {
      const args = createSchema.parse(input)
      return create(args.id, args.template, true, args)
    },
    async clone(source: string, newId: string, template?: string, prepare?: (dir: string) => Promise<void>) {
      await create(newId, template ?? source, template !== undefined, {}, prepare)
    },
    async remove(key: string, isTemplate: boolean) {
      if (isTemplate) template(key)
      else get(key)
      const trash = join(root, `.deleting-${crypto.randomUUID()}`)
      renameSync(folder(key, isTemplate), trash)
      if (!isTemplate) servers.delete(key)
      await rm(trash, { recursive: true })
    },
  }
}
