import { createWriteStream } from 'node:fs'
import { mkdtemp, rename, rm } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { Readable, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { parseDocument, stringify } from 'yaml'
import type { Client, Job } from '../common/index'

export class CliError extends Error {
  constructor(
    message: string,
    readonly code = 2,
  ) {
    super(message)
  }
}

export function yaml(text: string): unknown {
  const doc = parseDocument(text)
  if (doc.errors.length) throw new CliError('Invalid YAML: ' + doc.errors[0].message.split('\n')[0])
  return doc.toJS({ maxAliasCount: 100 })
}

export function mapping(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new CliError('Expected a YAML mapping.')
  return value as Record<string, unknown>
}

export function setField(config: unknown, key: string, value: unknown) {
  const parts = key.split('.')
  if (parts.some((part) => !part || ['__proto__', 'constructor', 'prototype'].includes(part))) {
    throw new CliError('Invalid configuration field path.')
  }
  let current: unknown = mapping(config)
  for (const [index, part] of parts.entries()) {
    if (Array.isArray(current) && (!/^(0|[1-9]\d*)$/.test(part) || Number(part) > current.length)) {
      throw new CliError('Invalid array index in configuration path.')
    }
    const fields = Array.isArray(current)
      ? (current as unknown as Record<string, unknown>)
      : mapping(current)
    if (index === parts.length - 1)
      Object.defineProperty(fields, part, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      })
    else {
      if (!Object.hasOwn(fields, part)) fields[part] = {}
      current = fields[part]
    }
  }
  return config
}

export const readText = (path: string) => (path === '-' ? Bun.stdin.text() : Bun.file(path).text())
export async function uploadBody(path: string) {
  if (path === '-') return Bun.stdin.stream()
  const file = Bun.file(path)
  if (!(await file.exists())) throw new CliError('Upload source does not exist.')
  return file.stream()
}

export async function download(response: Response, path: string) {
  if (!response.ok || !response.body) throw new Error(`Download failed (HTTP ${response.status}).`)
  const source = Readable.fromWeb(response.body as unknown as Parameters<typeof Readable.fromWeb>[0])
  if (path === '-') return pipeline(source, process.stdout, { end: false })
  const target = resolve(path)
  const staging = await mkdtemp(resolve(dirname(target), '.ownhost-download-'))
  const temporary = resolve(staging, 'content')
  try {
    await pipeline(source, createWriteStream(temporary, { mode: 0o600 }))
    await rename(temporary, target)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

export function output(value: unknown, json: boolean) {
  if (json) process.stdout.write(JSON.stringify(value ?? null) + '\n')
  else if (value !== undefined) process.stdout.write(stringify(value))
}

export async function question(prompt: string, json: boolean, secret = false) {
  if (json || !process.stdin.isTTY || !process.stderr.isTTY)
    throw new CliError('An interactive terminal is required; supply options for unattended use.')
  const muted = new Writable({
    write(_chunk, _encoding, done) {
      done()
    },
  })
  const readline = createInterface({
    input: process.stdin,
    output: secret ? muted : process.stderr,
    terminal: true,
  })
  const abort = new AbortController()
  readline.once('SIGINT', () => abort.abort(new CliError('Interrupted.', 130)))
  readline.once('close', () => abort.abort(new CliError('Input closed.')))
  if (secret) process.stderr.write(prompt)
  try {
    return await readline.question(secret ? '' : prompt, { signal: abort.signal })
  } catch (error) {
    throw abort.signal.reason ?? error
  } finally {
    readline.close()
    if (secret) process.stderr.write('\n')
  }
}

export async function confirm(yes: boolean | undefined, json: boolean, description: string) {
  if (yes) return
  if (json || !process.stdin.isTTY || !process.stderr.isTTY)
    throw new CliError('Confirmation required: pass --yes.')
  if ((await question(`${description} Type yes to confirm: `, json)) !== 'yes')
    throw new CliError('Not confirmed.')
}

export function interruption() {
  const controller = new AbortController()
  const interrupt = () => controller.abort(new CliError('Interrupted.', 130))
  const terminate = () => controller.abort(new CliError('Terminated.', 143))
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', terminate)
  return {
    signal: controller.signal,
    close() {
      process.removeListener('SIGINT', interrupt)
      process.removeListener('SIGTERM', terminate)
    },
  }
}

export function streamDenied(error: Error) {
  const status = (error as Error & { status?: number }).status
  return status !== undefined && status >= 400 && status < 500
}

// At most one read in flight; a notification during that read triggers another read.
export async function observe<T>(
  client: Client,
  read: () => Promise<T>,
  accept: (value: T) => boolean | void,
  signal: AbortSignal,
  poll?: number,
) {
  return new Promise<T | undefined>((resolve, reject) => {
    let pending = false
    let reading = false
    let finished = false
    let close: (() => void) | undefined
    let timer: ReturnType<typeof setInterval> | undefined
    const interrupted = () => finish(undefined, signal.reason)
    function finish(value?: T, error?: unknown) {
      if (finished) return
      finished = true
      close?.()
      clearInterval(timer)
      signal.removeEventListener('abort', interrupted)
      if (error !== undefined) reject(error)
      else resolve(value)
    }
    async function refresh() {
      pending = true
      if (reading || finished) return
      reading = true
      try {
        while (pending && !finished) {
          pending = false
          const value = await read()
          if (!finished && accept(value)) finish(value)
        }
      } catch (error) {
        finish(undefined, error)
      } finally {
        reading = false
      }
    }
    signal.addEventListener('abort', interrupted, { once: true })
    if (signal.aborted) return interrupted()
    try {
      close = client.stream(
        (event) => {
          if (event.type === 'change') void refresh()
        },
        (error) => {
          if (streamDenied(error)) finish(undefined, error)
        },
      )
    } catch (error) {
      return finish(undefined, error)
    }
    if (finished) return close()
    if (poll) timer = setInterval(refresh, poll)
    void refresh()
  })
}

export const terminal = (job: Job) => job.state !== 'queued' && job.state !== 'running'
export async function waitForJob(
  client: Client,
  id: string,
  progress: (job: Job) => void,
  initial?: Job,
) {
  if (initial && terminal(initial)) return initial
  if (initial) progress(initial)
  const interrupt = interruption()
  let previous = initial ? JSON.stringify(initial) : ''
  try {
    return (await observe(
      client,
      (): Promise<Job> => client.call('jobs.get', { id }),
      (job) => {
        if (terminal(job)) return true
        const current = JSON.stringify(job)
        if (current !== previous) progress(job)
        previous = current
        return false
      },
      interrupt.signal,
      2000,
    ))!
  } finally {
    interrupt.close()
  }
}
