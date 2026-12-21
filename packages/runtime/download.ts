import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { lstat, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { addAbortSignal, Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Progress } from './contracts'

export const providerHeaders = { 'User-Agent': 'Ownhost (https://github.com/FireSquid6/ownhost)' }

type Checksum = { algorithm: 'sha1' | 'sha256' | 'sha512'; value: string }
const hashLengths = { sha1: 40, sha256: 64, sha512: 128 }
const cacheDir = (root: string) => resolve(root, 'cache', 'downloads')
const cacheName = /^(?:url-[a-f0-9]{64}|sha1-[a-f0-9]{40}|sha256-[a-f0-9]{64}|sha512-[a-f0-9]{128})$/

interface Transfer {
  controller: AbortController
  listeners: Set<Progress>
  latest?: [number, string]
  result: Promise<string>
}

// A job may leave a shared transfer without cancelling anyone else's job.
export function shareTransfer() {
  const active = new Map<string, Transfer>()
  return async (
    key: string, progress: Progress, work: (progress: Progress) => Promise<string>,
  ): Promise<string> => {
    progress.signal.throwIfAborted()
    let transfer = active.get(key)
    while (transfer?.controller.signal.aborted) {
      await transfer.result.catch(() => undefined) // The abandoned job is still cleaning up.
      progress.signal.throwIfAborted()
      transfer = active.get(key)
    }
    if (!transfer) {
      const controller = new AbortController()
      const created: Transfer = {
        controller,
        listeners: new Set(),
        result: Promise.resolve().then(() => work({
          signal: controller.signal,
          update(percent, message) {
            created.latest = [percent, message]
            for (const listener of created.listeners) listener.update(percent, message)
          },
        })).finally(() => active.delete(key)),
      }
      active.set(key, created)
      transfer = created
    }
    const shared = transfer
    return new Promise((done, fail) => {
      const listener: Progress = { signal: progress.signal, update: (...args) => progress.update(...args) }
      const detach = () => {
        shared.listeners.delete(listener)
        progress.signal.removeEventListener('abort', abort)
      }
      const abort = () => {
        detach()
        if (shared.listeners.size) fail(progress.signal.reason)
        else shared.controller.abort(progress.signal.reason)
      }
      shared.listeners.add(listener)
      progress.signal.addEventListener('abort', abort, { once: true })
      shared.result.then(result => {
        detach()
        if (progress.signal.aborted) fail(progress.signal.reason)
        else done(result)
      }, error => {
        detach()
        fail(error)
      })
      if (shared.latest) progress.update(...shared.latest)
    })
  }
}

const sharedDownload = shareTransfer()

function httpsUrl(input: string, base?: URL) {
  const url = new URL(input, base)
  const host = url.hostname.toLowerCase()
  const dnsName = /^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(host)
  const localName = /\.(local|localhost|internal|test|invalid)$/.test(host)
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !dnsName || localName) {
    throw new Error('Download requires an HTTPS provider URL without credentials')
  }
  url.hash = ''
  return url
}

const redirectHosts: Readonly<Record<string, readonly string[]>> = {
  'github.com': ['release-assets.githubusercontent.com', 'objects.githubusercontent.com'],
}

async function request(initial: URL, signal: AbortSignal) {
  let url = initial
  for (let redirects = 0; ; redirects++) {
    const response = await fetch(url, { signal, headers: providerHeaders, redirect: 'manual' })
    if (![301, 302, 303, 307, 308].includes(response.status)) return response

    const location = response.headers.get('location')
    await response.body?.cancel()
    if (!location || redirects === 5) throw new Error('Invalid or excessive download redirects')
    const next = httpsUrl(location, url)
    if (next.origin !== url.origin && !redirectHosts[url.hostname]?.includes(next.hostname)) {
      throw new Error('Download redirected to an unapproved host')
    }
    url = next
  }
}

async function fileStat(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

async function matches(path: string, hash: Checksum, signal: AbortSignal) {
  const digest = createHash(hash.algorithm)
  for await (const chunk of addAbortSignal(signal, createReadStream(path))) digest.update(chunk)
  return digest.digest('hex') === hash.value
}

async function saveDownload(url: URL, target: string, progress: Progress, hash?: Checksum) {
  const { signal } = progress
  signal.throwIfAborted()
  const stat = await fileStat(target)
  if (stat && !stat.isFile()) throw new Error('Invalid download cache entry')
  if (stat?.size && (!hash || await matches(target, hash, signal))) {
    signal.throwIfAborted()
    progress.update(100, 'Using cached download')
    return target
  }

  progress.update(0, `Downloading from ${url.hostname}`)
  const response = await request(url, signal)
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel()
    throw new Error(`Download from ${url.hostname} failed (HTTP ${response.status})`)
  }
  const length = response.headers.get('content-length')
  const total = response.headers.has('content-encoding') ? 0 : Number(length)
  const digest = hash && createHash(hash.algorithm)
  const temp = `${target}.${randomUUID()}.part`
  let bytes = 0
  let last = 0
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, next) {
      digest?.update(chunk)
      bytes += chunk.length
      const percent = total > 0 ? Math.min(99, Math.floor(bytes / total * 100)) : 0
      const mib = Math.floor(bytes / 1024 ** 2)
      const marker = total > 0 ? percent : mib
      if (marker > last) {
        progress.update(percent, `Downloading from ${url.hostname} (${mib} MiB)`)
        last = marker
      }
      next(null, chunk)
    },
  })
  try {
    const source = Readable.fromWeb(response.body as unknown as Parameters<typeof Readable.fromWeb>[0])
    await pipeline(source, meter, createWriteStream(temp, { flags: 'wx', mode: 0o600 }), { signal })
    if (!bytes || (total > 0 && bytes !== total)) throw new Error('Incomplete download')
    if (hash && digest?.digest('hex') !== hash.value) throw new Error('Download checksum mismatch')
    signal.throwIfAborted()
    await rename(temp, target)
  } finally {
    await rm(temp, { force: true })
  }
  progress.update(100, 'Download complete')
  return target
}

// Callers must accept URLs only from their trusted providers, never directly from users.
export async function download(root: string, input: string, progress: Progress, hash?: Checksum) {
  const url = httpsUrl(input)
  const checksum = hash && { algorithm: hash.algorithm, value: hash.value.toLowerCase() }
  if (checksum && (!/^[0-9a-f]+$/.test(checksum.value) ||
      checksum.value.length !== hashLengths[checksum.algorithm])) {
    throw new Error('Invalid download checksum')
  }
  const key = checksum ? `${checksum.algorithm}-${checksum.value}` :
    `url-${createHash('sha256').update(url.href).digest('hex')}`
  const dir = cacheDir(root)
  const target = resolve(dir, key)
  return sharedDownload(target, progress, async shared => {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    return saveDownload(url, target, shared, checksum)
  })
}

export async function cacheInfo(root: string): Promise<{ bytes: number; files: number }> {
  const dir = cacheDir(root)
  const result = { bytes: 0, files: 0 }
  for (const file of await readdir(dir).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return [] as string[]
  })) {
    if (!cacheName.test(file)) continue
    const stat = await fileStat(resolve(dir, file))
    if (!stat?.isFile()) continue
    result.bytes += stat.size
    result.files++
  }
  return result
}

export async function clearCache(root: string): Promise<void> {
  await rm(cacheDir(root), { recursive: true, force: true })
}
