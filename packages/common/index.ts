import { z } from 'zod'

export const id = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/)
  .refine((s) => !['constructor', 'prototype', 'toString'].includes(s))
export const label = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/)
export const port = z.int().min(1).max(65535)
const destination = z.strictObject({
  type: z.enum(['local', 's3']),
  path: z.string().optional(),
  endpoint: z.string().optional(),
  bucket: z.string().optional(),
  prefix: z.string().regex(/^[\w-][\w.-]*(?:\/[\w-][\w.-]*)*$/, 'Expected a relative S3 prefix such as minecraft/home').optional(),
  credentialsFile: z.string().optional(),
  passwordFile: z.string().min(1),
}).refine((dest) => dest.type === 's3' || dest.prefix === undefined, 'Use path for local backups, not prefix')
const retention = z.strictObject({
  keepLast: z.int().positive().default(4),
  keepDaily: z.int().nonnegative().default(7),
  keepWeekly: z.int().nonnegative().default(4),
  keepMonthly: z.int().nonnegative().default(6),
})
const backup = z.strictObject({
  destinations: z.array(id).default([]),
  schedule: z.string().nullable().default(null),
  retention: retention.prefault({}),
  include: z.array(z.string()).default([]),
  exclude: z.array(z.string()).default([]),
  timeoutSeconds: z.int().positive().default(300),
})
const overrides = z.strictObject({
  destinations: z.array(id).optional(),
  schedule: z.string().nullable().optional(),
  retention: retention.optional(),
  include: z.array(z.string()).optional(),
  exclude: z.array(z.string()).optional(),
  timeoutSeconds: z.int().positive().optional(),
})
export const configSchema = z.strictObject({
  eulaAccepted: z.literal(true),
  admin: z
    .strictObject({
      host: z.string().min(1).default('127.0.0.1'),
      port: port.default(8787),
      tls: z.boolean().default(false),
    })
    .prefault({}),
  tls: z.strictObject({ certFile: z.string(), keyFile: z.string() }).optional(),
  domain: z.string().default('mc.example.com'),
  adminLabel: label.default('admin'),
  proxy: z
    .strictObject({
      enabled: z.boolean().default(false),
      exposeAdmin: z.boolean().default(false),
      host: z.string().default(''),
      port: port.default(2222),
      minecraftPort: port.default(25565),
      keyFile: z.string().default(''),
      hostKey: z.string().default(''),
    })
    .prefault({}),
  ports: z.strictObject({ min: port.default(25566), max: port.default(25999) }).prefault({}),
  backupDestinations: z.record(id, destination).default({}),
  backups: backup.prefault({}),
})
export function javaMajor(version?: string): number {
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?$/.exec(version?.trim() ?? '')
  if (!match) return 25
  const [, major, minor, patch = 0] = match.map(Number)
  if (major > 26 || (major === 26 && minor >= 1)) return 25
  if (major > 1 || (major === 1 && (minor > 20 || (minor === 20 && patch >= 5)))) return 21
  if (major === 1 && minor >= 18) return 17
  if (major === 1 && minor === 17) return 16
  return 8
}
const argument = z
  .string()
  .max(32768)
  .regex(/^[^\0]*$/)
const text = argument.min(1)
export const javaVersion = z.int().min(8).max(99)
export const launchSchema = z.strictObject({
  mode: z.enum(['jar', 'args', 'custom']).default('jar'),
  minecraftVersion: text.optional(),
  java: z.union([javaVersion, z.literal('auto')]).default('auto'),
  javaPath: text.optional(),
  jar: text.default('server.jar'),
  argsFile: text.optional(),
  executable: text.optional(),
  jvmArgs: z.array(argument).default([]),
  args: z.array(argument).default([]),
  env: z.record(z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/), argument).default({}),
  cwd: text.default('.'),
  distribution: text.optional(),
})
export type Launch = z.infer<typeof launchSchema>
export interface JavaEntry {
  major: number
  version: string
  path: string
  users: string[]
  update?: string
  bytes?: number
}
export interface Pack {
  id: string
  slug: string
  title: string
  description: string
}
const release = z
  .string()
  .max(128)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._+-]*$/)
export const softwareSchema = z
  .strictObject({
    type: z.enum(['vanilla', 'paper', 'fabric', 'forge', 'neoforge', 'modrinth']),
    minecraftVersion: release.optional(),
    version: release.optional(),
    project: text.max(2048).optional(),
    file: text.optional(),
  })
  .refine(
    (value) =>
      value.type === 'modrinth'
        ? Boolean(value.project) !== Boolean(value.file)
        : Boolean(value.minecraftVersion) && !value.project && !value.file,
    'Supply a Minecraft version, or exactly one Modrinth project or file',
  )
export type Software = z.infer<typeof softwareSchema>
export const serverSchema = z.strictObject({
  launch: launchSchema.prefault({}),
  name: z.string().min(1),
  memoryMB: z.int().positive().default(2048),
  autostart: z.boolean().default(false),
  restart: z
    .strictObject({
      policy: z.enum(['never', 'on-failure', 'always']).default('on-failure'),
      maxAttempts: z.int().nonnegative().default(3),
      delaySeconds: z.int().nonnegative().default(10),
    })
    .prefault({}),
  readiness: z.enum(['ping', 'tcp']).default('ping'),
  startupTimeoutSeconds: z.int().positive().default(300),
  minecraft: z.strictObject({
    hostname: label.optional(),
    port,
    bind: z.literal('127.0.0.1').default('127.0.0.1'),
  }),
  http: z.array(z.strictObject({ hostname: label, port })).default([]),
  backups: overrides.prefault({}),
})
export type Config = z.infer<typeof configSchema>
export type ServerConfig = z.infer<typeof serverSchema>
export type Status = 'stopped' | 'starting' | 'running' | 'stopping' | 'restarting' | 'failed'
export interface Instance {
  id: string
  config: ServerConfig
  status: Status
  players?: number
  maxPlayers?: number
  cpu?: number
  memoryMB?: number
  startedAt?: number
  error?: string
}
export interface Job {
  id: string
  action: string
  server?: string
  state: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted'
  progress: number
  message: string
  createdAt: number
  result?: unknown
}
export interface EventRecord {
  id: number
  time: number
  level: 'info' | 'warn' | 'error'
  message: string
  server?: string
}
export type HostedRoute = { serverId: string; hostname: string; kind: 'free' | 'paid' }
export type HostedStatus =
  | { status: 'waiting'; code: string; warning?: string }
  | { status: 'linked'; plan?: 'free' | 'paid'; routes: HostedRoute[]; warning?: string }

export interface Snapshot {
  hosted?: HostedStatus
  config: Config
  servers: Instance[]
  templates: string[]
  jobs: Job[]
  events: EventRecord[]
  host: {
    name: string
    uptime: number
    cpu: number
    memoryMB: number
    totalMemoryMB: number
    diskGB: number
    totalDiskGB: number
    proxy: 'connected' | 'disconnected' | 'disabled'
    proxyVersion?: string
    proxyWarning?: string
  }
  nextBackups: Record<string, number>
}
export const actions = [
  'overview',
  'java.list',
  'java.install',
  'java.remove',
  'cache.info',
  'cache.clear',
  'modrinth.search',
  'software.install',
  'proxy.prepare',
  'proxy.pair',
  'hosted.start',
  'hosted.refresh',
  'hosted.cancel',
  'hosted.publish',
  'hosted.unpublish',
  'hosted.delete-free',
  'hosted.unlink',
  'config.get',
  'config.apply',
  'servers.create',
  'servers.delete',
  'servers.get',
  'servers.apply',
  'servers.start',
  'servers.stop',
  'servers.restart',
  'templates.create',
  'templates.delete',
  'templates.get',
  'templates.apply',
  'console.send',
  'console.logs',
  'jobs.get',
  'jobs.cancel',
  'users.list',
  'users.invite',
  'users.reset',
  'users.delete',
  'sessions.list',
  'sessions.revoke',
  'tokens.create',
  'tokens.list',
  'tokens.revoke',
  'files.list',
  'files.mkdir',
  'files.delete',
  'files.move',
  'files.copy',
  'files.compress',
  'files.extract',
  'properties.get',
  'properties.set',
  'players.list',
  'players.add',
  'players.remove',
  'players.edit',
  'backups.create',
  'backups.list',
  'backups.preview',
  'backups.pin',
  'backups.unpin',
  'backups.prune',
  'backups.restore',
  'backups.browse',
] as const
export type Action = (typeof actions)[number]
export const requestSchema = z.strictObject({
  action: z.enum(actions),
  args: z.record(z.string(), z.unknown()).default({}),
})
export type Args = Record<string, unknown>
export type JobAction =
  | 'java.install'
  | 'software.install'
  | `servers.${'start' | 'stop' | 'restart'}`
  | `backups.${'create' | 'restore' | 'prune'}`
type Credential = { id: string; email: string; name: string; createdAt: number }
export interface Player {
  uuid?: string
  ip?: string
  name?: string
  reason?: string
  source?: string
  expires?: string
  level?: number
  bypassesPlayerLimit?: boolean
}
export type Template = Omit<ServerConfig, 'name' | 'minecraft' | 'http' | 'autostart'>
type Results = Record<JobAction | 'jobs.get' | 'jobs.cancel', Job> & {
  overview: Snapshot
  'java.list': JavaEntry[]
  'cache.info': { bytes: number; files: number }
  'modrinth.search': Pack[]
  'proxy.prepare': { command: string; publicKey: string }
  'proxy.pair': { host: string; domain: string; port: number; minecraftPort: number; httpsPort: number }
  'config.get': Config
  'config.apply': Config
  'servers.get': ServerConfig
  'servers.create': ServerConfig
  'templates.get': Template
  'templates.create': Template
  'users.list': { id: string; email: string }[]
  'users.invite': { code: string; expiresAt: number }
  'tokens.list': Credential[]
  'sessions.list': Credential[]
  'tokens.create': { token: string }
  'files.list': { name: string; directory: boolean; size: number }[]
  'properties.get': Record<string, string>
  'players.list': Player[]
  'backups.preview': { include: string[]; exclude: string[] }
  'backups.list': { id: string; time: string; paths: string[]; tags: string[]; destination: string }[]
  'backups.browse': { path: string; type: string; size: number }[]
  'backups.pin': { id: string }
  'backups.unpin': { id: string }
}
export type Result<A extends Action, P extends Args> = A extends 'console.logs'
  ? P extends { render: string }
    ? import('../web/terminal-view').TerminalLine[]
    : string[]
  : A extends keyof Results
    ? Results[A]
    : null
export interface Client {
  overview(): Promise<Snapshot>
  call<A extends Action, P extends Args = Args>(action: A, args?: P): Promise<Result<A, P>>
  login(email: string, password: string, code?: string): Promise<{ token?: string }>
  stream(
    onEvent: (event: { type: 'change' | 'log'; server?: string; line?: string }) => void,
    onError?: (error: Error) => void,
  ): () => void
  download(args: Args): Promise<Response>
  upload(args: Args, body: Blob | ReadableStream<Uint8Array>): Promise<void>
}
export function message(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
