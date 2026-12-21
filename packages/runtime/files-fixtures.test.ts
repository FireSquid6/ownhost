import { afterEach, beforeEach, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { Header } from 'tar'
import { parse, stringify } from 'yaml'
import { configSchema, serverSchema } from '../common'
import { files } from './files'

let root: string
let server: string
let templateRoot: string
let fileApi: ReturnType<typeof files>
let applies: unknown[]
const selected = { id: 'test' }
const gameConfig = serverSchema.parse({ name: 'Fixture', minecraft: { port: 25567 } })

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ownhost-files-'))
  server = join(root, 'servers/test')
  templateRoot = join(root, 'templates/test')
  mkdirSync(join(server, 'data'), { recursive: true })
  mkdirSync(join(templateRoot, 'data'), { recursive: true })
  writeFileSync(join(server, 'ownhost.yaml'), stringify(gameConfig))
  applies = []
  fileApi = files({
    root,
    config: () => configSchema.parse({ eulaAccepted: true }),
    servers: () => [{ id: 'test', status: 'running', config: gameConfig }],
    event() {}, change() {}, log() {},
    async apply(id, template, config) {
      applies.push({ id, template, config })
      if (!template && !serverSchema.safeParse(config).success) throw new Error('Invalid server configuration')
      const path = template ? join(templateRoot, 'template.yaml') : join(server, 'ownhost.yaml')
      writeFileSync(path, stringify(config))
    },
  })
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function body(value: string | Uint8Array) {
  return new Response(typeof value === 'string' ? value : new Uint8Array(value)).body!
}

function fixtureTar(...members: { path: string; type?: Header['type']; content?: string; linkpath?: string }[]) {
  const blocks: Buffer[] = []
  for (const member of members) {
    const bytes = Buffer.from(member.content ?? '')
    const header = Buffer.alloc(512)
    new Header({ mode: 0o644, size: bytes.length, type: 'File', ...member }).encode(header)
    blocks.push(header, bytes, Buffer.alloc((512 - bytes.length % 512) % 512))
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]))
}

for (const template of [false, true]) {
  test(`binary and directory round trip with ${template ? 'template' : 'running server'} root`, async () => {
    const args = { ...selected, template }
    const binary = new Uint8Array([0, 255, 254, 0, 10, 65])
    await fileApi.call('files.mkdir', { ...args, path: 'data/nested' })
    await fileApi.upload({ ...args, path: 'data/nested/@binary' }, body(binary))
    expect(await fileApi.call('files.list', { ...args, path: 'data' })).toMatchObject([{ name: 'nested', directory: true }])
    await fileApi.call('files.copy', { ...args, path: 'data/nested', dest: 'copy' })
    await fileApi.call('files.move', { ...args, path: 'copy/@binary', dest: 'copy/renamed' })
    const file = await fileApi.download({ ...args, path: 'copy/renamed' })
    expect(file.headers.get('content-length')).toBe(String(binary.length))
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(binary)

    const archive = await fileApi.download({ ...args, path: 'copy' })
    await fileApi.upload({ ...args, path: 'unpacked', extract: true }, archive.body!)
    await fileApi.call('files.compress', { ...args, path: 'unpacked', dest: 'archive.tar.gz' })
    await fileApi.call('files.extract', { ...args, path: 'archive.tar.gz', dest: 'extracted' })
    expect(readFileSync(join(template ? templateRoot : server, 'extracted/renamed'))).toEqual(Buffer.from(binary))
    await fileApi.call('files.delete', { ...args, path: 'extracted' })
    expect(existsSync(join(template ? templateRoot : server, 'extracted'))).toBe(false)
  })
}

test('streams a file without accumulating either body', async () => {
  const chunk = new Uint8Array(64 * 1024).fill(173)
  const hash = createHash('sha256')
  let remaining = 512
  const path = { ...selected, path: 'data/large.bin' }
  await fileApi.upload(path, new ReadableStream({ pull(controller) {
    if (remaining-- === 0) return controller.close()
    hash.update(chunk)
    controller.enqueue(chunk)
  } }))
  const received = createHash('sha256')
  const response = await fileApi.download(path)
  const reader = response.body!.getReader()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    received.update(value)
  }
  expect(response.headers.get('content-length')).toBe(String(chunk.length * 512))
  expect(received.digest('hex')).toBe(hash.digest('hex'))
})

test('interrupted uploads preserve old bytes and remove staging; completion checks the original version', async () => {
  const path = { ...selected, path: 'data/replace' }
  const original = join(server, path.path)
  writeFileSync(original, 'original')
  let stop!: (error?: Error) => void
  const pulled = Promise.withResolvers<void>()
  let count = 0
  const stream = new ReadableStream<Uint8Array>({ pull(controller) {
    if (count++ === 0) return controller.enqueue(new Uint8Array([1, 2, 3]))
    pulled.resolve()
    return new Promise<void>(resolve => {
      stop = error => {
        if (error) controller.error(error)
        else controller.close()
        resolve()
      }
    })
  } })
  const upload = fileApi.upload(path, stream)
  await pulled.promise
  stop(new Error('connection lost'))
  await expect(upload).rejects.toThrow()
  expect(readFileSync(original, 'utf8')).toBe('original')
  expect(readdirSync(server).sort()).toEqual(['data', 'ownhost.yaml'])

  const conflict = new ReadableStream<Uint8Array>({ pull(controller) {
    writeFileSync(original, 'external edit')
    controller.enqueue(new Uint8Array([5]))
    controller.close()
  } })
  await expect(fileApi.upload(path, conflict)).rejects.toThrow('changed on disk')
  expect(readFileSync(original, 'utf8')).toBe('external edit')
})

test('blocks traversal, symlinks, hard links and linked entity roots', async () => {
  const sentinel = join(root, 'sentinel')
  writeFileSync(sentinel, 'untouched')
  symlinkSync(root, join(server, 'escape'))
  linkSync(sentinel, join(server, 'hardlink'))
  symlinkSync(root, join(root, 'servers/alias'))
  for (const path of ['../sentinel', sentinel, 'escape/sentinel', 'hardlink', 'C:\\sentinel']) {
    await expect(fileApi.download({ ...selected, path })).rejects.toThrow()
    await expect(fileApi.upload({ ...selected, path }, body('bad'))).rejects.toThrow()
  }
  await expect(fileApi.call('files.list', { id: 'alias', path: '' })).rejects.toThrow()
  await expect(fileApi.call('files.copy', { ...selected, path: 'data', dest: 'escape/copy' })).rejects.toThrow()
  await expect(fileApi.call('files.compress', { ...selected, path: '', dest: 'bad.tar.gz' })).rejects.toThrow()
  expect(readFileSync(sentinel, 'utf8')).toBe('untouched')
  expect(existsSync(join(server, 'bad.tar.gz'))).toBe(false)
})

test('rejects unsafe archive members before moving any extracted content', async () => {
  const sentinel = join(root, 'sentinel')
  writeFileSync(sentinel, 'untouched')
  const members = [
    { path: '../sentinel', content: 'bad' }, { path: sentinel, content: 'bad' },
    { path: 'sym', type: 'SymbolicLink', linkpath: sentinel }, { path: 'hard', type: 'Link', linkpath: sentinel },
    { path: 'fifo', type: 'FIFO' }, { path: 'also-safe/../sentinel', content: 'bad' },
  ] as const
  for (const member of members) {
    const archive = fixtureTar({ path: 'safe', content: 'file' }, member)
    await expect(fileApi.upload({ ...selected, path: 'new-tree', extract: true }, body(archive))).rejects.toThrow()
    expect(existsSync(join(server, 'new-tree'))).toBe(false)
  }
  const valid = fixtureTar({ path: 'safe', content: 'file' })
  await expect(fileApi.upload({ ...selected, path: 'new-tree', extract: true }, body(valid.subarray(0, -10)))).rejects.toThrow()
  expect(readFileSync(sentinel, 'utf8')).toBe('untouched')
  expect(readdirSync(server).sort()).toEqual(['data', 'ownhost.yaml'])
})

test('managed YAML is validated on direct uploads, copies and root extraction', async () => {
  const configPath = join(server, 'ownhost.yaml')
  const original = readFileSync(configPath, 'utf8')
  await expect(fileApi.upload({ ...selected, path: 'ownhost.yaml' }, body('name: [bad]'))).rejects.toThrow('Invalid server configuration')
  await expect(fileApi.upload({ ...selected, path: '', extract: true }, body(fixtureTar(
    { path: './ownhost.yaml', content: 'name: [bad]' }, { path: 'untouched', content: 'file' },
  )))).rejects.toThrow('Invalid server configuration')
  expect(existsSync(join(server, 'untouched'))).toBe(false)
  await expect(fileApi.call('files.move', { ...selected, path: 'ownhost.yaml', dest: 'away' })).rejects.toThrow()
  await expect(fileApi.call('files.delete', { ...selected, path: '' })).rejects.toThrow()
  expect(readFileSync(configPath, 'utf8')).toBe(original)

  const updated = { ...gameConfig, name: 'Changed' }
  await fileApi.upload({ ...selected, path: 'candidate' }, body(stringify(updated)))
  await fileApi.call('files.copy', { ...selected, path: 'candidate', dest: 'ownhost.yaml' })
  expect(parse(readFileSync(configPath, 'utf8'))).toEqual(updated)
  await fileApi.upload({ ...selected, path: '', extract: true }, body(fixtureTar({ path: 'ownhost.yaml', content: original })))
  expect(parse(readFileSync(configPath, 'utf8'))).toEqual(gameConfig)
  await fileApi.upload({ ...selected, template: true, path: 'template.yaml' }, body('memoryMB: 4096'))
  expect(applies.at(-1)).toEqual({ ...selected, template: true, config: { memoryMB: 4096 } })
})

test('property edits preserve comments, duplicates, escapes, line endings and unknown entries', async () => {
  const path = join(server, 'data/server.properties')
  const original = '# a setting\r\nwhite-list=false\r\nwhite-list : false\r\nfoo\\ bar=first\\\r\n  second\r\nserver-port=25567\r\nlast=with\\u0020space'
  writeFileSync(path, original)
  expect(await fileApi.call('properties.get', selected)).toMatchObject({
    'white-list': 'false', 'foo bar': 'firstsecond', last: 'with space',
  })
  await fileApi.call('properties.set', { ...selected, key: 'white-list', value: 'true' })
  expect(readFileSync(path, 'utf8')).toBe(original.replace('white-list : false', 'white-list : true'))
  await fileApi.call('properties.set', { ...selected, key: 'new:key', value: ' π\nmore' })
  expect(await fileApi.call('properties.get', selected)).toMatchObject({ 'new:key': ' π\nmore', 'white-list': 'true' })
  await expect(fileApi.call('properties.set', { ...selected, key: 'view-distance', value: 'invalid' })).rejects.toThrow('integer')
  await expect(fileApi.call('properties.set', { ...selected, key: 'server-port', value: '25566' })).rejects.toThrow('managed')
})

const online = { uuid: '12345678-abcd-4ef0-9812-123456789abc', name: 'Online' }
const offline = { uuid: 'b50ad385-829d-3141-a216-7e7d7539ba7f', name: 'Notch' }

for (const list of ['whitelist', 'ops', 'banned-players', 'banned-ips']) {
  test(`edits Minecraft ${list} entries directly`, async () => {
    const args = { ...selected, list }
    const ban = { created: '2026-01-01 00:00:00 +0000', expires: 'forever', source: 'Test', reason: 'Fixture' }
    const entries = {
      whitelist: offline,
      ops: { ...online, level: 2, bypassesPlayerLimit: true },
      'banned-players': { ...offline, ...ban },
      'banned-ips': { ip: '2001:db8::1', ...ban },
    }
    const entry = entries[list as keyof typeof entries]
    const key = 'ip' in entry ? entry.ip : entry.uuid
    expect(await fileApi.call('players.list', args)).toEqual([])
    await fileApi.call('players.add', { ...args, entry })
    await expect(fileApi.call('players.add', { ...args, entry })).rejects.toThrow('already exists')
    const patch = 'reason' in entry ? { reason: 'Changed' } : { name: 'Changed' }
    await fileApi.call('players.edit', { ...args, key, entry: patch })
    const path = join(server, 'data', list + '.json')
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual([{ ...entry, ...patch }])
    await fileApi.call('players.remove', { ...args, key })
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual([])
  })
}

test('rejects a concurrent Minecraft list write between read and commit', async () => {
  const path = join(server, 'data/whitelist.json')
  writeFileSync(path, JSON.stringify([offline]))
  await expect(fileApi.call('players.add', {
    ...selected, list: 'whitelist',
    get entry() {
      writeFileSync(path, '[]')
      return online
    },
  })).rejects.toThrow('changed on disk')
  expect(readFileSync(path, 'utf8')).toBe('[]')
  await expect(fileApi.call('players.add', { ...selected, list: 'whitelist', entry: { name: 'MissingUUID' } }))
    .rejects.toThrow('UUID')
})
