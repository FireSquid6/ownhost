import { open, readFile, rename, rm } from 'node:fs/promises'
import { z } from 'zod'
import { hostname } from './preface'
import { publicKey } from './transport'

const machineId = z.uuid().transform(id => id.toLowerCase())
const snapshotSchema = z.object({
  machines: z.array(z.object({ id: machineId, publicKey: z.string() })),
  routes: z.array(z.object({ hostname: z.string(), machineId })),
})

export function parseSnapshot(input: unknown) {
  const snapshot = snapshotSchema.parse(input)
  const machines = new Map<string, ReturnType<typeof publicKey>>()
  for (const machine of snapshot.machines) {
    if (machines.has(machine.id)) throw new Error('Duplicate relay machine')
    machines.set(machine.id, publicKey(Buffer.from(machine.publicKey)))
  }
  const routes = new Map<string, string>()
  for (const route of snapshot.routes) {
    const name = hostname(route.hostname)
    if (routes.has(name) || !machines.has(route.machineId)) throw new Error('Invalid relay route')
    routes.set(name, route.machineId)
  }
  return { snapshot, machines, routes }
}

export type RelaySnapshot = ReturnType<typeof parseSnapshot>

const usageSchema = z.object({
  hostname: z.string().refine(name => {
    try { return name === hostname(name) } catch { return false }
  }),
  receivedBytes: z.int().nonnegative(),
  sentBytes: z.int().nonnegative(),
  connections: z.int().nonnegative(),
})
const sampleSchema = z.object({ sampleId: z.uuid(), usage: z.array(usageSchema).min(1) })

type Usage = z.infer<typeof usageSchema>
type Sample = z.infer<typeof sampleSchema>

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

async function writeJson(path: string, json: string) {
  const temporary = `${path}.${crypto.randomUUID()}.tmp`
  const file = await open(temporary, 'wx', 0o600)
  try {
    try {
      await file.writeFile(json)
      await file.sync()
    } finally {
      await file.close()
    }
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true })
  }
}

export async function relayControl(options: {
  cloudUrl: string; token: string; statePath: string
}, signal: AbortSignal) {
  const endpoint = new URL('/api/relay', options.cloudUrl)
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error('Invalid relay cloud URL')
  }
  const outbox = `${options.statePath}.usage`
  const initial = parseSnapshot({ machines: [], routes: [] })
  let cached: RelaySnapshot | undefined
  let pending: Sample | undefined
  let pendingWritten = false
  try {
    const saved = await readJson(options.statePath)
    if (saved !== undefined) cached = parseSnapshot(saved)
  } catch {
    console.warn('Managed relay could not load its routing cache')
  }
  try {
    const saved = await readJson(outbox)
    if (saved !== undefined) {
      pending = sampleSchema.parse(saved)
      pendingWritten = true
    }
  } catch {
    console.warn('Managed relay could not recover its pending usage sample')
  }
  let lastWritten = cached && JSON.stringify(cached.snapshot)
  // shortcut: only the in-flight sample survives a crash; journal counters if lossless metering is required.
  const counters = new Map<string, Usage>()

  async function request(method: 'GET' | 'POST', body?: string) {
    const response = await fetch(endpoint, {
      method, body, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
      headers: { Authorization: `Bearer ${options.token}`, 'Cache-Control': 'no-cache',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    })
    if (method === 'GET' && response.ok) return response.json()
    await response.body?.cancel()
    if (!response.ok) throw new Error('Relay cloud request failed')
  }

  return {
    initial: cached ?? initial,
    async refresh(apply: (state: RelaySnapshot) => void) {
      const next = parseSnapshot(await request('GET'))
      if (signal.aborted) return
      apply(next)
      const json = JSON.stringify(next.snapshot)
      if (lastWritten === json) return
      await writeJson(options.statePath, json)
      lastWritten = json
    },
    count(name: string, receivedBytes: number, sentBytes: number, connections = 0) {
      const usage = counters.get(name) ?? { hostname: name, receivedBytes: 0, sentBytes: 0, connections: 0 }
      usage.receivedBytes += receivedBytes
      usage.sentBytes += sentBytes
      usage.connections += connections
      counters.set(name, usage)
    },
    async submitUsage() {
      if (!pending && counters.size) {
        pending = { sampleId: crypto.randomUUID(), usage: [...counters.values()] }
        counters.clear()
      }
      if (!pending || signal.aborted) return
      const body = JSON.stringify(pending)
      if (!pendingWritten) {
        await writeJson(outbox, body)
        pendingWritten = true
      }
      await request('POST', body)
      await rm(outbox, { force: true })
      pending = undefined
      pendingWritten = false
    },
  }
}
