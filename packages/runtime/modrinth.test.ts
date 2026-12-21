import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchSchema } from '../common'
import { installPack, searchPacks } from './modrinth'

type ZipMember = [name: string, content: string | Buffer, mode?: number]
function zip(members: ZipMember[]): Buffer {
  const local: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  let directorySize = 0
  for (const [filename, content, mode = 0o100644] of members) {
    const name = Buffer.from(filename)
    const bytes = Buffer.from(content)
    const checksum = Bun.hash.crc32(bytes)

    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20, 4)
    header.writeUInt32LE(checksum, 14)
    header.writeUInt32LE(bytes.length, 18)
    header.writeUInt32LE(bytes.length, 22)
    header.writeUInt16LE(name.length, 26)

    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    entry.writeUInt16LE(0x0314, 4)
    header.copy(entry, 6, 4, 28)
    entry.writeUInt32LE((mode << 16) >>> 0, 38)
    entry.writeUInt32LE(offset, 42)

    local.push(header, name, bytes)
    central.push(entry, name)
    offset += header.length + name.length + bytes.length
    directorySize += entry.length + name.length
  }
  const footer = Buffer.alloc(22)
  footer.writeUInt32LE(0x06054b50)
  footer.writeUInt16LE(members.length, 8)
  footer.writeUInt16LE(members.length, 10)
  footer.writeUInt32LE(directorySize, 12)
  footer.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, ...central, footer])
}

const digest = (contents: string | Buffer, algorithm = 'sha512') =>
  createHash(algorithm).update(contents).digest('hex')
const minecraft = '1.21.1'
const mod = 'fixture Minecraft mod'
const modPath = 'mods/fixture.jar'
const modUrl = 'https://cdn.modrinth.com/data/fixture.jar'
const rogue = 'https://unapproved.example/fixture.jar'
const packUrl = 'https://cdn.modrinth.com/data/fixture.mrpack'
const jar = 'fixture Minecraft server jar'
const jarUrl = 'https://piston-data.mojang.com/server.jar'
const metadataUrl = 'https://piston-meta.mojang.com/test-version.json'
const manifestUrl = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const metadata = JSON.stringify({ downloads: { server: { url: jarUrl, sha1: digest(jar, 'sha1') } } })
const manifest = { versions: [{ id: minecraft, url: metadataUrl, sha1: digest(metadata, 'sha1') }] }
const fabricApi = 'https://meta.fabricmc.net/v2/versions'
const fabricGame = `${fabricApi}/loader/${minecraft}`
const fabricJar = `${fabricGame}/0.16.10/1.0.3/server/jar`
const requiredFile = { path: modPath, hashes: { sha512: digest(mod) }, downloads: [modUrl] }

function index(files: unknown[], dependencies: Record<string, string> = { minecraft }): ZipMember {
  const manifest = { game: 'minecraft', formatVersion: 1, dependencies, files }
  return ['modrinth.index.json', JSON.stringify(manifest)]
}

let root: string
let data: string
let fetchMock: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>>
const launch = launchSchema.parse({})
const progress = { signal: new AbortController().signal, update() {} }

function mockFetch(implementation: (...args: Parameters<typeof fetch>) => Promise<Response>) {
  fetchMock.mockImplementation(Object.assign(implementation, { preconnect: fetch.preconnect }))
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'oh-modrinth-test-'))
  data = join(root, 'data')
  await mkdir(data)
  fetchMock = spyOn(globalThis, 'fetch')
  mockFetch(async (input) => {
    switch (String(input)) {
      case manifestUrl: return Response.json(manifest)
      case metadataUrl: return new Response(metadata)
      case fabricGame:
        return Response.json([
          { loader: { version: '0.17.0', stable: true } },
          { loader: { version: '0.16.10', stable: true } },
        ])
      case `${fabricApi}/installer`: return Response.json([{ version: '1.0.3', stable: true }])
      case jarUrl:
      case fabricJar: return new Response(jar)
      case modUrl: return new Response(mod)
      default: throw new Error(`Unexpected fetch: ${input}`)
    }
  })
})
afterEach(async () => {
  fetchMock.mockRestore()
  await rm(root, { recursive: true, force: true })
})

async function uploaded(entries: ZipMember[], minecraftVersion?: string) {
  const file = join(root, 'fixture.mrpack')
  await writeFile(file, zip(entries))
  return installPack(root, data, { type: 'modrinth', file, minecraftVersion }, launch, progress)
}

test('search limits results to server packs and browses empty queries by downloads', async () => {
  const pack = { slug: 'pack', title: 'Pack', description: 'Fixture' }
  mockFetch(async (input, options) => {
    const url = new URL(String(input))
    expect(url.pathname).toBe('/v2/search')
    expect(url.searchParams.get('query')).toBe('')
    expect(url.searchParams.get('index')).toBe('downloads')
    expect(JSON.parse(url.searchParams.get('facets')!)).toEqual([
      ['project_type:modpack'], ['server_side:required', 'server_side:optional'],
    ])
    expect(new Headers(options?.headers).get('user-agent')).toContain('Ownhost')
    return Response.json({ hits: [{ project_id: 'pack-id', ...pack }] })
  })
  expect(await searchPacks('  ')).toEqual([{ id: 'pack-id', ...pack }])
})

test('imports server-required files and layers server overrides over common overrides', async () => {
  const resolved = await uploaded([
    index([
      { ...requiredFile, downloads: [rogue, modUrl], env: { server: 'required', client: 'unsupported' } },
      { ...requiredFile, path: 'mods/client.jar', downloads: [rogue], env: { server: 'unsupported' } },
      { ...requiredFile, path: 'mods/optional.jar', downloads: [rogue], env: { server: 'optional' } },
    ], { minecraft, 'fabric-loader': '0.16.10' }),
    ['server-overrides/config/settings.txt', 'server'],
    ['overrides/config/settings.txt', 'common'],
    ['overrides/config/common.txt', 'both'],
    ['overrides/eula.txt', 'eula=true'],
    ['client-overrides/config/client.txt', 'client'],
  ])
  expect(resolved).toMatchObject({ mode: 'jar', minecraftVersion: minecraft })
  expect(await readFile(join(data, resolved.jar), 'utf8')).toBe(jar)
  expect(await readFile(join(data, modPath), 'utf8')).toBe(mod)
  expect(await readdir(join(data, 'mods'))).toEqual(['fixture.jar'])
  expect(await readFile(join(data, 'config/settings.txt'), 'utf8')).toBe('server')
  expect((await readdir(join(data, 'config'))).sort()).toEqual(['common.txt', 'settings.txt'])
  expect(await readdir(data)).not.toContain('eula.txt')
  const requests = fetchMock.mock.calls.map(([input]) => String(input))
  expect(requests).toContain(fabricJar)
  expect(requests).not.toContain(rogue)
})

test('resolves a Modrinth version URL and selects a mrpack over other assets', async () => {
  const archive = zip([index([])])
  const upstream = fetchMock.getMockImplementation()!
  const versionUrl = 'https://api.modrinth.com/v2/project/fixture/version/pack-id'
  mockFetch(async (input, options) => {
    switch (String(input)) {
      case versionUrl: return Response.json({ game_versions: [minecraft], files: [
        { filename: 'other.zip', primary: true, url: rogue, hashes: { sha512: digest('other') } },
        { filename: 'server.mrpack', primary: false, url: packUrl, hashes: { sha512: digest(archive) } },
      ] })
      case packUrl: return new Response(new Uint8Array(archive))
      default: return upstream(input, options)
    }
  })
  const result = await installPack(root, data, {
    type: 'modrinth', project: 'https://modrinth.com/modpack/fixture/version/pack-id',
  }, launch, progress)
  expect(result.minecraftVersion).toBe(minecraft)
  expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain(packUrl)
})

test('requests the latest compatible release and rejects a mismatched pack download', async () => {
  mockFetch(async (input) => {
    const url = new URL(String(input))
    if (url.href === packUrl) return new Response('not the declared pack')
    expect(url.host).toBe('api.modrinth.com')
    expect(url.pathname).toBe('/v2/project/fixture/version')
    expect(url.searchParams.get('game_versions')).toBe(JSON.stringify([minecraft]))
    expect(url.searchParams.get('limit')).toBe('1')
    return Response.json([{ game_versions: [minecraft], files: [
      { filename: 'fixture.mrpack', primary: true, url: packUrl, hashes: { sha512: digest('expected') } },
    ] }])
  })
  const result = installPack(root, data, {
    type: 'modrinth', project: 'fixture', minecraftVersion: minecraft,
  }, launch, progress)
  await expect(result).rejects.toThrow(/checksum mismatch/i)
  expect(await readdir(data)).toEqual([])
})

test('rejects a listed mod whose contents do not match its hash', async () => {
  const result = uploaded([index([{ ...requiredFile, hashes: { sha512: digest('different') } }])])
  await expect(result).rejects.toThrow('No successful approved download')
  expect(await readdir(join(data, 'mods'))).toEqual([])
})

test.each([
  { index: index([]), file: ['overrides/../escape', 'bad'] as ZipMember, error: /invalid|\.\./i },
  { index: index([]), file: ['overrides/config/link', '/tmp', 0o120777] as ZipMember, error: /link/i },
  { index: index([]), file: ['overrides/config:stream', 'bad'] as ZipMember, error: /invalid/i },
  { index: index([{ ...requiredFile, path: '../escape' }]), error: /relative path/i },
  { index: index([requiredFile, { ...requiredFile, path: 'Mods/Fixture.jar' }]), error: /conflicting/i },
  { index: index([], { minecraft, 'quilt-loader': '0.28.1' }), error: /unsupported.*quilt/i },
])('rejects an invalid pack before server installation %#', async (fixture) => {
  const entries = fixture.file ? [fixture.index, fixture.file] : [fixture.index]
  await expect(uploaded(entries)).rejects.toThrow(fixture.error)
  expect(fetchMock).not.toHaveBeenCalled()
  expect(await readdir(data)).toEqual([])
})

test('rejects incompatible Minecraft versions before downloading the server', async () => {
  await expect(uploaded([index([])], '1.20.1')).rejects.toThrow(`requires Minecraft ${minecraft}`)
  expect(fetchMock).not.toHaveBeenCalled()
})
