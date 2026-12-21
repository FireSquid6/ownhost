import { afterEach, beforeEach, expect, mock, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { cacheInfo, clearCache, download } from './download'

const url = 'https://example.com/server.jar'
const payload = 'test download'
const hash = { algorithm: 'sha256', value: createHash('sha256').update(payload).digest('hex') } as const
let root: string
const realFetch = globalThis.fetch
const request = mock<(...args: Parameters<typeof fetch>) => Promise<Response>>()
const job = () => {
  const controller = new AbortController()
  const percentages: number[] = []
  const update = (percent: number) => percentages.push(percent)
  return { controller, percentages, signal: controller.signal, update }
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'ownhost-cache-'))
  request.mockReset().mockImplementation(async () => { throw new Error('Unexpected GET') })
  globalThis.fetch = Object.assign(request, { preconnect: realFetch.preconnect })
})
afterEach(async () => {
  globalThis.fetch = realFetch
  await rm(root, { recursive: true, force: true })
})

test('shares content-addressed downloads, streams progress and serves them offline', async () => {
  const headers = { 'content-length': String(payload.length) }
  const bytes = new TextEncoder().encode(payload)
  const started = Promise.withResolvers<void>()
  let source: ReadableStreamDefaultController<Uint8Array>
  request.mockImplementation(async (_url, init) => {
    expect(new Headers(init?.headers).get('user-agent')).toContain('Ownhost')
    return new Response(new ReadableStream<Uint8Array>({ start(controller) {
      source = controller
      controller.enqueue(bytes.subarray(0, 4))
      started.resolve()
    } }), { headers })
  })
  const first = job()
  const second = job()
  const partial = Promise.withResolvers<void>()
  const one = download(root, url, { ...first, update(percent) {
    first.update(percent)
    if (percent > 0) partial.resolve()
  } }, hash)
  await started.promise
  await partial.promise
  const two = download(root, 'https://mirror.example.com/artifact.jar', second, hash)
  expect(await cacheInfo(root)).toEqual({ bytes: 0, files: 0 })
  source!.enqueue(bytes.subarray(4))
  source!.close()
  const [path, shared] = await Promise.all([one, two])
  expect(path).toBe(shared)
  expect(isAbsolute(path)).toBe(true)
  expect(await Bun.file(path).text()).toBe(payload)
  const percent = Math.floor(4 / payload.length * 100)
  expect(first.percentages).toContain(percent)
  expect(second.percentages).toContain(percent)
  expect(second.percentages.at(-1)).toBe(100)
  expect(await download(root, url, job(), hash)).toBe(path)
  expect(request).toHaveBeenCalledTimes(1)
  expect(await cacheInfo(root)).toEqual({ bytes: payload.length, files: 1 })
  await clearCache(root)
  expect(await cacheInfo(root)).toEqual({ bytes: 0, files: 0 })
  expect(await Bun.file(path).exists()).toBe(false)
})

test('rejects bad bodies and checksum mismatches; replaces a corrupted cache hit', async () => {
  request.mockResolvedValueOnce(new Response(payload, { headers: { 'content-length': '1000' } }))
  await expect(download(root, url, job())).rejects.toThrow('Incomplete download')
  request.mockResolvedValueOnce(new Response('wrong body'))
  await expect(download(root, url, job(), hash)).rejects.toThrow('checksum mismatch')
  expect(await readdir(join(root, 'cache', 'downloads'))).toEqual([])

  request.mockImplementation(async () => new Response(payload))
  const path = await download(root, url, job(), hash)
  await writeFile(path, 'corrupt')
  expect(await download(root, url, job(), hash)).toBe(path)
  expect(await Bun.file(path).text()).toBe(payload)
  expect(request).toHaveBeenCalledTimes(4)
})

test('rejects insecure URLs and unsafe redirects; allows GitHub release assets', async () => {
  for (const bad of ['http://example.com/artifact', 'https://user@example.com/', 'https://127.0.0.1/']) {
    await expect(download(root, bad, job())).rejects.toThrow('requires an HTTPS provider URL')
  }
  for (const redirect of ['http://example.com/artifact', 'https://untrusted.example.net/artifact']) {
    request.mockResolvedValueOnce(Response.redirect(redirect, 302))
    await expect(download(root, url, job())).rejects.toThrow('Download')
  }
  expect(request).toHaveBeenCalledTimes(2)
  const cdn = 'https://release-assets.githubusercontent.com/test'
  request.mockResolvedValueOnce(Response.redirect(cdn, 302))
  request.mockResolvedValueOnce(new Response(payload))
  const artifact = await download(root, 'https://github.com/adoptium/test', job())
  expect(await Bun.file(artifact).text()).toBe(payload)
  expect(String(request.mock.calls.at(-1)?.[0])).toBe(cdn)
})

test('cancelling a subscriber does not cancel a shared download', async () => {
  const response = Promise.withResolvers<Response>()
  request.mockReturnValueOnce(response.promise)
  const first = job()
  const one = download(root, url, first)
  const two = download(root, url, job())
  first.controller.abort(new Error('first cancelled'))
  await expect(one).rejects.toThrow('first cancelled')
  response.resolve(new Response(payload))
  expect(await Bun.file(await two).text()).toBe(payload)
  expect(request).toHaveBeenCalledTimes(1)
})

test('cancelling the only subscriber cleans up the partial download', async () => {
  const firstChunk = Promise.withResolvers<void>()
  request.mockImplementation(async () => new Response(new ReadableStream<Uint8Array>({ start(controller) {
    controller.enqueue(new TextEncoder().encode(payload))
  } }), { headers: { 'content-length': '100' } }))
  const { controller, signal } = job()
  const result = download(root, url, { signal, update: percent => {
    if (percent > 0) firstChunk.resolve()
  } })
  await firstChunk.promise
  controller.abort(new Error('cancelled'))
  await expect(result).rejects.toThrow()
  expect(await readdir(join(root, 'cache', 'downloads'))).toEqual([])
  request.mockResolvedValueOnce(new Response(payload))
  expect(await Bun.file(await download(root, url, job())).text()).toBe(payload)
})
