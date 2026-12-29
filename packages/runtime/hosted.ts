import { lstatSync, readFileSync, rmSync } from 'node:fs'
import { createConnection } from 'node:net'
import { hostname as machineName } from 'node:os'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import { utils } from 'ssh2'
import { parse } from 'yaml'
import { z } from 'zod'
import { id, port, label, message, type HostedStatus, type ServerConfig } from '../common'
import { hostname, minecraftLimit, minecraftName, readPreface } from '../proxy/preface'
import { bridge, lanes, loopback, privateKey, tunnel } from '../proxy/transport'
import { atomicYaml } from './config'

const endpoint = 'https://ownhost.dev/api/runtime'
const pollInterval = 15_000
const nameLimit = 80
const credential = z.string().min(1).max(512).regex(/^[!-~]+$/)
const dnsName = z.string().max(254).transform((value, ctx) => {
  try {
    return hostname(value)
  } catch {
    ctx.addIssue({ code: 'custom', message: 'Invalid DNS hostname' })
    return z.NEVER
  }
})
const plan = z.enum(['free', 'paid'])
const routes = z.array(z.object({ serverId: id, hostname: dnsName, kind: plan })).refine(
  (entries) => new Set(entries.map((route) => route.hostname)).size === entries.length,
  'Duplicate hosted hostname',
)
const synced = z.object({ routes, plan })
const started = z.object({ id: credential, code: credential, secret: credential })
const claimed = z.object({
  status: z.literal('linked'),
  machineId: z.uuid(),
  host: dnsName,
  port,
  fingerprint: z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}$/),
})
const claimResult = z.discriminatedUnion('status', [z.object({ status: z.literal('waiting') }), claimed])
const saved = z.discriminatedUnion('status', [
  started.extend({ status: z.literal('waiting'), key: z.string() }),
  claimed.extend({ secret: credential, key: z.string(), cache: synced.optional() }),
])
type State = z.infer<typeof saved>
type Mutation = 'publish' | 'unpublish' | 'delete-free'

function load(path: string): State | undefined {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return
  if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid?.() || (stat.mode & 0o077)) {
    throw Error('Hosted state must be an owner-only regular file')
  }
  const state = saved.safeParse(parse(readFileSync(path, 'utf8'), { maxAliasCount: 0 }))
  if (!state.success) throw Error('Invalid hosted state file')
  if (privateKey(Buffer.from(state.data.key)).type !== 'ssh-ed25519') throw Error('Invalid hosted SSH key')
  return state.data
}

function validate<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data)
  if (!result.success) throw Error('Invalid hosted service response')
  return result.data
}

class CloudError extends Error {
  constructor(readonly status: number, detail?: string) {
    super(`Hosted service: ${detail || `HTTP ${status}`}`)
  }
}

export function hosted(options: {
  root: string
  adminPort: number
  runningMinecraft(serverId: string): ServerConfig['minecraft'] | undefined
  change(): void
  fetch?(input: string, init: RequestInit): Promise<Response>
  dial?: typeof tunnel
}) {
  const path = join(options.root, 'hosted.yaml')
  const request = options.fetch ?? globalThis.fetch
  const dial = options.dial ?? tunnel
  const shutdown = new AbortController()
  const games = new Map<Duplex, { name: string; serverId: string }>()
  let state = load(path)
  let allowed = allowlist(state)
  let warning: string | undefined
  let connected = false
  let stopTunnel: (() => void) | undefined
  let work: Promise<unknown> | undefined

  function allowlist(next: State | undefined) {
    const routes = next?.status === 'linked' ? next.cache?.routes : undefined
    return new Map(routes?.map((route) => [route.hostname, route.serverId]))
  }

  function openTunnel(link: z.infer<typeof claimed> & { key: string }) {
    return dial({
      host: link.host, port: link.port, key: Buffer.from(link.key), fingerprint: link.fingerprint,
      username: link.machineId, onlyLane: lanes.minecraft,
    }, (lane, stream) => {
      if (lane !== lanes.minecraft) return stream.destroy()
      readPreface(stream, minecraftLimit, minecraftName, (name, first, rest) => {
        if (stream.destroyed) return
        const serverId = allowed.get(name)
        const local = serverId && options.runningMinecraft(serverId)
        if (!serverId || !local || local.bind !== loopback || local.port === options.adminPort) {
          return stream.destroy()
        }
        games.set(stream, { name, serverId })
        stream.once('close', () => games.delete(stream))
        const target = createConnection(local.port, loopback)
        target.write(first)
        if (rest.length) target.write(rest)
        bridge(stream, target)
        stream.resume()
      })
    }, (value) => {
      connected = value
      options.change()
    })
  }

  function setState(next: State | undefined) {
    if (next) atomicYaml(path, next)
    state = next
    allowed = allowlist(next)
    for (const [stream, game] of games) {
      if (allowed.get(game.name) !== game.serverId) stream.destroy()
    }
    if (next?.status === 'linked') {
      stopTunnel ??= openTunnel(next)
    } else {
      stopTunnel?.()
      stopTunnel = undefined
    }
    options.change()
    if (!next) rmSync(path, { force: true })
  }

  async function cloud(body: object, token?: string) {
    const response = await request(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(6_000)]),
    })
    const data: unknown = await response.json().catch(() => undefined)
    shutdown.signal.throwIfAborted()
    if (!response.ok) {
      const error = z.object({ error: z.string().max(300) }).safeParse(data)
      throw new CloudError(response.status, error.data?.error)
    }
    return data
  }

  async function authorized(link: Extract<State, { status: 'linked' }>, body: { action: string }) {
    try {
      const data = await cloud(body, link.secret)
      if (body.action === 'unlink') setState(undefined)
      else {
        const cache = validate(synced, data)
        if (JSON.stringify(cache) !== JSON.stringify(link.cache)) setState({ ...link, cache })
      }
      if (warning) {
        warning = undefined
        options.change()
      }
    } catch (error) {
      if (error instanceof CloudError && error.status === 401) setState(undefined)
      throw error
    }
  }

  async function refresh() {
    if (state?.status === 'waiting') {
      const { id, secret, key } = state
      try {
        const result = validate(claimResult, await cloud({ action: 'claim', id, secret }))
        if (result.status === 'linked') setState({ ...result, key, secret })
      } catch (error) {
        if (error instanceof CloudError && error.status === 410) setState(undefined)
        throw error
      }
    }
    if (state?.status === 'linked') await authorized(state, { action: 'sync' })
  }

  function run<T>(task: () => Promise<T>) {
    shutdown.signal.throwIfAborted()
    if (work) throw Error('Hosted request in progress. Try again shortly.')
    const pending = task().finally(() => { work = undefined })
    work = pending
    return pending
  }

  function poll() {
    if (!state || work) return
    return run(async () => {
      let next: string | undefined
      try {
        await refresh()
      } catch (error) {
        if (shutdown.signal.aborted) return
        next = message(error)
      }
      if (warning !== next) {
        warning = next
        options.change()
      }
    })
  }

  if (state?.status === 'linked') stopTunnel = openTunnel(state)
  void poll()
  const timer = setInterval(poll, pollInterval)
  timer.unref()
  return {
    status(): HostedStatus | undefined {
      if (state?.status === 'waiting') return { status: 'waiting', code: state.code, warning }
      if (state?.status === 'linked') {
        return { status: 'linked', plan: state.cache?.plan, routes: state.cache?.routes ?? [], warning }
      }
    },
    connected: () => connected,
    hasRoute: (serverId: string) => [...allowed.values()].includes(serverId),
    start(name: unknown) {
      return run(async () => {
        if (state) throw Error('Hosted networking is already set up or awaiting approval')
        const givenName = name ?? machineName().slice(0, nameLimit)
        const displayName = z.string().trim().min(1).max(nameLimit).parse(givenName)
        const key = utils.generateKeyPairSync('ed25519')
        const startedPair = validate(started, await cloud({
          action: 'start', publicKey: key.public, name: displayName,
        }))
        warning = undefined
        setState({ ...startedPair, status: 'waiting', key: key.private })
      })
    },
    async refresh() {
      await (work ?? poll())
    },
    cancel() {
      if (work) throw Error('Hosted request in progress. Try again shortly.')
      if (state?.status !== 'waiting') throw Error('No pending hosted link')
      setState(undefined)
    },
    mutate(action: Mutation, serverId: string, world?: unknown) {
      return run(async () => {
        if (state?.status !== 'linked') throw Error('Link this runtime to Ownhost first')
        const body = { action, serverId, ...(action === 'publish' && { world: label.parse(world) }) }
        await authorized(state, body)
      })
    },
    unlink() {
      return run(async () => {
        if (state?.status !== 'linked') throw Error('No hosted link')
        await authorized(state, { action: 'unlink' })
      })
    },
    stop() {
      clearInterval(timer)
      shutdown.abort()
      stopTunnel?.()
    },
  }
}
