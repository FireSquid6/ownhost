import { afterEach, beforeEach, expect, mock, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { create } from 'tar'
import { launchSchema } from '../common'
import { clearCache } from './download'
import { ensureJava, listJava, removeJava, resolveJava } from './java'

const realFetch = globalThis.fetch
const request = mock<(...args: Parameters<typeof fetch>) => Promise<Response>>()
let scratch: string
let root: string
const progress = () => ({ signal: new AbortController().signal, update: mock(() => {}) })

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'ownhost-java-'))
  root = join(scratch, 'ownhost')
  request.mockReset().mockImplementation(async () => { throw new Error('Offline') })
  globalThis.fetch = Object.assign(request, { preconnect: realFetch.preconnect })
})
afterEach(async () => {
  globalThis.fetch = realFetch
  await rm(scratch, { recursive: true, force: true })
})

async function jdk(version: string, escapedLink = false) {
  const source = join(scratch, version)
  const home = join(source, 'jdk', ...(process.platform === 'darwin' ? ['Contents', 'Home'] : []))
  const bin = join(home, 'bin')
  await mkdir(bin, { recursive: true })
  await writeFile(join(home, 'release'), version)
  await writeFile(join(bin, 'java'), '#!/bin/sh\nexit 0\n', { mode: 0o700 })
  await symlink(escapedLink ? '../../../../../outside' : '../release', join(bin, 'release-link'))
  const tarball = join(scratch, `${version}.tar.gz`)
  await create({ cwd: source, gzip: true, file: tarball }, ['jdk'])
  const bytes = await readFile(tarball)
  return {
    bytes,
    url: `https://github.com/adoptium/temurin21-binaries/releases/download/${version}/jdk.tar.gz`,
    version,
    checksum: createHash('sha256').update(bytes).digest('hex'),
  }
}

function host(release: Awaited<ReturnType<typeof jdk>>) {
  request.mockImplementation(async (input) => {
    if (String(input) === release.url) return new Response(new Uint8Array(release.bytes))
    const url = new URL(String(input))
    expect(url.origin).toBe('https://api.adoptium.net')
    expect(url.pathname).toBe('/v3/assets/latest/21/hotspot')
    expect(url.searchParams.get('image_type')).toBe('jdk')
    expect(url.searchParams.get('architecture')).toBe(process.arch === 'arm64' ? 'aarch64' : 'x64')
    expect(url.searchParams.get('os')).toBe(process.platform === 'darwin' ? 'mac' : 'linux')
    const asset = (link: string) => ({
      binary: { package: { link, checksum: release.checksum } },
      version: { major: 21, openjdk_version: release.version },
    })
    return Response.json([asset(release.url.replace('tar.gz', 'pkg')), asset(release.url)])
  })
}

test('deduplicates installs, selects archives and uses Java offline after clearing downloads', async () => {
  host(await jdk('21.0.1+12'))
  const first = progress()
  const second = progress()
  const launch = launchSchema.parse({ minecraftVersion: '1.20.5' })
  const [path, shared] = await Promise.all([
    resolveJava(root, launch, first), ensureJava(root, 21, second, true),
  ])
  expect(path).toBe(shared)
  expect(isAbsolute(path)).toBe(true)
  expect(Bun.spawnSync([path]).exitCode).toBe(0)
  expect(await readFile(join(dirname(path), 'release-link'), 'utf8')).toBe('21.0.1+12')
  expect(request).toHaveBeenCalledTimes(2)
  expect(first.update).toHaveBeenLastCalledWith(100, 'Installed Temurin Java 21.0.1+12')
  expect(second.update).toHaveBeenLastCalledWith(100, 'Installed Temurin Java 21.0.1+12')
  await clearCache(root)
  request.mockImplementation(async () => { throw new Error('Offline') })
  expect(await ensureJava(root, 21, progress())).toBe(path)
  const entries = await listJava(root, false)
  expect(entries).toEqual([{ major: 21, version: '21.0.1+12', path, bytes: expect.any(Number) }])
  expect(entries[0].bytes).toBeGreaterThan(0)
  expect(request).toHaveBeenCalledTimes(2)
  expect(await listJava(root, true)).toEqual(entries)
})

test('reports available updates, rejects unsafe archives, then switches to a valid new install', async () => {
  host(await jdk('21.0.1+12'))
  const previous = await ensureJava(root, 21, progress())
  host(await jdk('21.0.2+1', true))
  expect((await listJava(root, true))[0].update).toBe('21.0.2+1')
  expect(await ensureJava(root, 21, progress())).toBe(previous)
  await expect(ensureJava(root, 21, progress(), true)).rejects.toThrow('Unsafe')
  expect((await listJava(root, false))[0].path).toBe(previous)
  expect(await readdir(join(root, 'java', '21'))).toHaveLength(2)

  host(await jdk('21.0.2+2'))
  const controller = new AbortController()
  await expect(ensureJava(root, 21, {
    signal: controller.signal,
    update(_percent, message) {
      if (message.startsWith('Extracting')) controller.abort(new Error('Cancelled update'))
    },
  }, true)).rejects.toThrow('Cancelled update')
  expect((await listJava(root, false))[0].path).toBe(previous)
  expect(await readdir(join(root, 'java', '21'))).toHaveLength(2)

  const updated = await ensureJava(root, 21, progress(), true)
  expect(updated).not.toBe(previous)
  expect((await listJava(root, true))[0]).toMatchObject({ path: updated, version: '21.0.2+2' })
  expect(await Bun.file(previous).exists()).toBe(true)
  expect(await ensureJava(root, 21, progress(), true)).toBe(updated)
  await removeJava(root, 21)
  expect(await listJava(root, false)).toEqual([])
  expect(await Bun.file(previous).exists()).toBe(false)
  expect(await Bun.file(updated).exists()).toBe(false)
})

test('external Java takes precedence and must be an absolute executable file', async () => {
  const path = join(scratch, 'external-java')
  await writeFile(path, '')
  const launch = launchSchema.parse({ javaPath: path, java: 21 })
  await expect(resolveJava(root, launch, progress())).rejects.toThrow('absolute path')
  await chmod(path, 0o700)
  expect(await resolveJava(root, launch, progress())).toBe(path)
  for (const javaPath of [scratch, 'relative']) {
    await expect(resolveJava(root, { ...launch, javaPath }, progress())).rejects.toThrow('absolute path')
  }
  expect(await listJava(root, false)).toEqual([])
  expect(request).not.toHaveBeenCalled()
})
