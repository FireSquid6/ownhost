import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  renameSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { client } from '../common/client'
import { configSchema, javaMajor, type Client, type Job } from '../common'
import { atomicYaml, catalog } from './config'
import { init, run } from './index'
import { limiter } from './listeners'

const address = 'admin@example.org',
  password = 'test-fixture-only'
function temp() {
  return mkdtempSync(join(tmpdir(), 'oh-test-'))
}
async function fixture() {
  const root = temp()
  const socket = join(root, 'ownhost.sock')
  const path = join(root, 'config.yaml')
  const probe = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } })
  const port = probe.port
  probe.stop(true)
  await init(root, address, password, true)
  atomicYaml(path, configSchema.parse({ eulaAccepted: true, admin: { port } }))
  let app = await run(root, 'test shell')
  const url = `http://127.0.0.1:${port}`
  return {
    root,
    socket,
    path,
    url,
    local: client({ socket }),
    async restart() {
      await app.stop()
      app = await run(root, 'test shell')
    },
    async [Symbol.asyncDispose]() {
      await app.stop()
      rmSync(root, { recursive: true, force: true })
    },
  }
}

test('requires EULA acceptance and does not clobber an initialized root', async () => {
  const root = temp()
  try {
    await expect(init(root, address, password, false)).rejects.toThrow('EULA')
    await init(root, address, password, true)
    await expect(init(root, address, password, true)).rejects.toThrow('empty')
    expect(statSync(root).mode & 0o777).toBe(0o700)
  } finally {
    rmSync(root, { recursive: true })
  }
})
test('port exhaustion, conflicting routes, manual overrides and directory migration', async () => {
  await using f = await fixture()
  const api = f.local
  const busy = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } })
  try {
    const config = await api.call('config.get')
    config.ports = { min: busy.port, max: busy.port }
    await api.call('config.apply', { config })
    await api.call('templates.create', { id: 'pack' })
    const create = { template: 'pack', id: 'test', hostname: 'test' }
    await expect(api.call('servers.create', create)).rejects.toThrow('available')
    expect(existsSync(join(f.root, 'servers/test'))).toBe(false)
    config.ports = { min: 25566, max: 25999 }
    await api.call('config.apply', { config })
    const server = await api.call('servers.create', create)
    await expect(api.call('servers.create', create)).rejects.toThrow('exists')
    await expect(api.call('servers.create', { ...create, id: 'other' })).rejects.toThrow('duplicate')
    const change = (config: unknown) => api.call('servers.apply', { id: 'test', config })
    await expect(change({ ...server, minecraft: { port: busy.port } })).rejects.toThrow('unavailable')
    await expect(change({ ...server, http: [{ hostname: 'admin', port: 8123 }] })).rejects.toThrow('reserved')
    await expect(change({ ...server, http: [{ hostname: 'map', port: config.admin.port }] })).rejects.toThrow(
      'reserved',
    )
    server.http = [{ hostname: 'test', port: 8123 }]
    await change(server)
    await using other = await fixture()
    cpSync(join(f.root, 'servers/test'), join(other.root, 'servers/test'), { recursive: true })
    await other.restart()
    expect(await other.local.call('servers.get', { id: 'test' })).toEqual(server)
    await expect(api.call('servers.delete', { id: 'test' })).rejects.toThrow('confirmation')
    await api.call('servers.delete', { id: 'test', yes: true })
    expect((await api.overview()).servers).toHaveLength(0)
  } finally {
    busy.stop(true)
  }
})

test('cloning a starter server preserves the launcher JAR, not its live world or routes', async () => {
  const root = temp()
  try {
    await init(root, address, password, true)
    const records = catalog(root)
    await records.addTemplate('base', {})
    const source = await records.addServer({ id: 'source', template: 'base', hostname: 'main' })
    const data = join(root, 'servers/source/data')
    writeFileSync(join(data, 'server.jar'), 'fixture launcher')
    writeFileSync(join(data, 'private.dat'), 'not selected')
    await records.clone('source', 'copy', undefined, async (dir) => {
      writeFileSync(join(dir, 'data/level.dat'), 'restored')
    })
    const target = join(root, 'servers/copy/data')
    expect(readFileSync(join(target, 'server.jar'), 'utf8')).toBe('fixture launcher')
    expect(readFileSync(join(target, 'level.dat'), 'utf8')).toBe('restored')
    expect(existsSync(join(target, 'private.dat'))).toBe(false)
    expect(records.get('copy').minecraft.hostname).toBeUndefined()
    expect(records.get('copy').minecraft.port).not.toBe(source.minecraft.port)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('nested working directories align properties, backups, and loader clones', async () => {
  await using f = await fixture()
  const api = f.local
  const id = 'nested'
  const server = await api.call('servers.create', { id })
  const path = 'data/pack/libraries/loader/unix_args.txt'
  const data = join(f.root, 'servers', id, 'data/pack')
  mkdirSync(join(data, 'libraries/loader'), { recursive: true })
  mkdirSync(join(data, 'my-world'))
  writeFileSync(join(data, 'server.properties'), 'level-name=my-world\n')
  await api.upload({ id, path }, new Blob(['loader args']))
  server.launch = {
    ...server.launch,
    mode: 'args',
    cwd: '{serverDir}/pack',
    argsFile: 'libraries/loader/unix_args.txt',
  }
  await api.call('servers.apply', { id, config: server })
  expect((await api.call('properties.get', { id }))['level-name']).toBe('my-world')
  expect((await api.call('backups.preview', { id })).include).toContain('data/pack/my-world')
  await catalog(f.root).clone(id, 'copy')
  expect(readFileSync(join(f.root, 'servers/copy', path), 'utf8')).toBe('loader args')
  expect(existsSync(join(f.root, 'servers/copy/data/pack/my-world'))).toBe(false)
})

test('Java selection uses Minecraft release boundaries and a safe default', () => {
  for (const [version, expected] of Object.entries({
    '1.7.10': 8,
    '1.16.5': 8,
    '1.17': 16,
    '1.17.1': 16,
    '1.18': 17,
    '1.20.4': 17,
    '1.20.5': 21,
    '1.21.11': 21,
    '26.1': 25,
    '26.1.2': 25,
    '27.0': 25,
    snapshot: 25,
  }))
    expect(javaMajor(version)).toBe(expected)
  expect(javaMajor()).toBe(25)
})

async function finished(api: Client, job: Job) {
  const done = Promise.withResolvers<Job>()
  const stop = api.stream(
    () =>
      void api.call('jobs.get', { id: job.id }).then((current) => {
        if (!['queued', 'running'].includes(current.state)) done.resolve(current)
      }, done.reject),
    done.reject,
  )
  try {
    return await done.promise
  } finally {
    stop()
  }
}

test('install jobs publish verified software once, share artifacts and preserve launch settings', async () => {
  await using f = await fixture()
  const api = f.local
  const original = globalThis.fetch
  const sha1 = (text: string) => createHash('sha1').update(text).digest('hex')
  const jar = 'not an executable game'
  const metadata = JSON.stringify({
    downloads: { server: { url: 'https://piston-data.mojang.com/game.jar', sha1: sha1(jar) } },
  })
  let downloads = 0
  const ready = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  globalThis.fetch = Object.assign(
    async (input: Parameters<typeof fetch>[0], options?: RequestInit) => {
      const url = String(input)
      if (!url.startsWith('https:')) return original(input, options)
      if (url.endsWith('version_manifest_v2.json'))
        return Response.json({
          versions: [
            { id: '1.17.1', url: 'https://piston-meta.mojang.com/fixture.json', sha1: sha1(metadata) },
          ],
        })
      if (url.endsWith('/fixture.json')) return new Response(metadata)
      if (url.endsWith('/game.jar')) {
        downloads++
        ready.resolve()
        await release.promise
        return new Response(jar)
      }
      throw Error('Unexpected URL ' + url)
    },
    { preconnect: original.preconnect },
  )
  try {
    const software = { type: 'vanilla', minecraftVersion: '1.17.1' }
    await api.call('templates.create', { id: 'base', config: { launch: { java: 21 } } })
    const job = await api.call('software.install', { id: 'base', template: true, software })
    await ready.promise
    await expect(api.call('cache.clear')).rejects.toThrow('downloads')
    await expect(api.call('servers.create', { id: 'early', template: 'base' })).rejects.toThrow('busy')
    release.resolve()
    expect((await finished(api, job)).state).toBe('succeeded')
    const copy = await api.call('servers.create', { id: 'copy', template: 'base' })
    expect(copy.launch).toMatchObject({ java: 21, minecraftVersion: '1.17.1', distribution: 'vanilla' })
    expect(readFileSync(join(f.root, 'servers/copy/data/server.jar'), 'utf8')).toBe(jar)
    await api.call('servers.create', { id: 'blank' })
    const install = async () => finished(api, await api.call('software.install', { id: 'blank', software }))
    expect((await install()).state).toBe('succeeded')
    expect((await install()).state).toBe('failed')
    expect(downloads).toBe(1)
    expect((await api.call('cache.info')).files).toBe(2)
    await api.call('cache.clear')
    expect((await api.call('cache.info')).files).toBe(0)
    await f.restart()
    expect(readFileSync(join(f.root, 'servers/blank/data/server.jar'), 'utf8')).toBe(jar)
    expect((await api.call('servers.get', { id: 'blank' })).launch.java).toBe('auto')
    await expect(api.call('java.remove', { major: 16 })).rejects.toThrow('in use')
    await expect(api.call('java.remove', { major: 21 })).rejects.toThrow('in use')
  } finally {
    release.resolve()
    globalThis.fetch = original
  }
})

test('interrupted install restores an empty target and checks paths before provider access', async () => {
  await using f = await fixture()
  const api = f.local
  const id = 'fixture'
  await api.call('servers.create', { id })
  const stage = join(f.root, 'servers/.ownhost-install-fixture')
  mkdirSync(stage)
  renameSync(join(f.root, 'servers/fixture/data'), join(stage, 'previous'))
  await f.restart()
  expect(existsSync(join(f.root, 'servers/fixture/data/eula.txt'))).toBe(true)
  const job = await api.call('software.install', {
    id,
    software: { type: 'modrinth', file: '../private.mrpack' },
  })
  expect((await finished(api, job)).message).toContain('relative path')
  expect((await api.call('servers.get', { id })).launch.distribution).toBeUndefined()
})

test('fixed-window login limiter with fake clock', () => {
  let now = 0
  const allow = limiter(() => now)
  for (let n = 0; n < 12; n++) expect(allow('a')).toBe(true)
  expect(allow('a')).toBe(false)
  expect(allow('b')).toBe(true)
  now = 60000
  expect(allow('a')).toBe(true)
})
test('Unix recovery, private API authentication, cookie CSRF, key revocation and single-instance lease', async () => {
  await using f = await fixture()
  expect(statSync(f.socket).mode & 0o777).toBe(0o600)
  await expect(run(f.root, 'test')).rejects.toThrow('already active')
  const anonymous = client({ url: f.url })
  await expect(anonymous.overview()).rejects.toThrow('Unauthorized')
  const { token } = await anonymous.login(address, password)
  expect(token).toBeTruthy()
  const authorized = client({ url: f.url, token })
  expect((await authorized.overview()).host.name).toBe((await f.local.overview()).host.name)
  const { code } = await authorized.call('users.invite')
  const member = await anonymous.login('second@example.org', password, code)
  expect(member.token).toBeTruthy()
  await expect(anonymous.login('third@example.org', password, code)).rejects.toThrow('Unauthorized')
  const login = await fetch(f.url + '/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-ownhost': '1', origin: f.url },
    body: JSON.stringify({ email: address, password, browser: true }),
  })
  expect(await login.json()).toEqual({})
  const cookie = login.headers.get('set-cookie')!
  expect(cookie).toContain('HttpOnly')
  const headers = { cookie: cookie.split(';')[0], 'content-type': 'application/json' }
  const body = JSON.stringify({ action: 'users.list', args: {} })
  expect((await fetch(f.url + '/api/call', { method: 'POST', headers, body })).status).toBe(403)
  expect(
    (
      await fetch(f.url + '/api/call', {
        method: 'POST',
        headers: { ...headers, 'x-ownhost': '1', origin: 'https://not-allowed.example' },
        body,
      })
    ).status,
  ).toBe(403)
  const rejected = await fetch(f.url + '/api/live', {
    headers: { ...headers, origin: 'https://other.example', connection: 'Upgrade', upgrade: 'websocket' },
  })
  expect(rejected.status).toBe(403)
  const key = await authorized.call('tokens.create', { name: 'integration' })
  const automation = client({ url: f.url, token: key.token })
  const [record] = await automation.call('tokens.list')
  expect(record.name).toBe('integration')
  await f.local.call('tokens.revoke', { id: record.id })
  await expect(automation.overview()).rejects.toThrow('Unauthorized')
  await f.restart()
  const [admin] = (await authorized.call('users.list')).filter(
    (user: { email: string }) => user.email === address,
  )
  await f.local.call('users.reset', { id: admin.id, password: 'replacement' })
  await expect(authorized.overview()).rejects.toThrow('Unauthorized')
})

function opened(api: Client) {
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const stop = api.stream((event) => {
    if (event.type === 'change') resolve()
  }, reject)
  return { promise, stop }
}
test('replay signal over socket and authenticated WS, revocation closes stream', async () => {
  await using f = await fixture()
  const { token } = await client({ url: f.url }).login(address, password)
  const network = client({ url: f.url, token })
  const socket = opened(f.local)
  await socket.promise
  socket.stop()
  const openedWs = Promise.withResolvers<void>(),
    closedWs = Promise.withResolvers<Error>()
  const stop = network.stream(() => openedWs.resolve(), closedWs.resolve)
  try {
    await openedWs.promise
    await network.call('sessions.revoke', { id: 'current' })
    expect((await closedWs.promise).message).toContain('Unauthorized')
  } finally {
    stop()
  }
})

test('catalog copies portable templates, streams files and rejects partial configuration changes', async () => {
  await using f = await fixture()
  const api = f.local
  await api.call('templates.create', { id: 'fabric', config: { memoryMB: 4096 } })
  const file = { id: 'fabric', template: true, path: 'data/test.txt' }
  await api.upload(file, new Blob(['initial']))
  const first = await api.call('servers.create', { id: 'survival', template: 'fabric', hostname: 'world' })
  expect(first.memoryMB).toBe(4096)
  await api.upload(file, new Blob(['updated']))
  const second = await api.call('servers.create', { id: 'creative', template: 'fabric' })
  expect(second.minecraft.port).not.toBe(first.minecraft.port)
  await api.call('templates.delete', { id: 'fabric', yes: true })
  const survival = { id: 'survival', path: 'data/test.txt' }
  expect(await (await api.download(survival)).text()).toBe('initial')
  expect(await (await api.download({ ...survival, id: 'creative' })).text()).toBe('updated')
  expect(readFileSync(join(f.root, 'servers/survival/data/eula.txt'), 'utf8')).toContain('eula=true')
  await expect(api.call('servers.apply', { id: 'creative', config: first })).rejects.toThrow()
  const before = readFileSync(f.path)
  await expect(
    api.call('config.apply', { config: { eulaAccepted: true, ports: { min: 42, max: 1 } } }),
  ).rejects.toThrow('range')
  expect(readFileSync(f.path)).toEqual(before)
  const config = await api.call('config.get')
  config.domain = 'mc.example.net'
  await api.call('config.apply', { config })
  await f.restart()
  expect((await api.overview()).config.domain).toBe(config.domain)
  expect(await api.call('servers.get', { id: 'creative' })).toEqual(second)
  writeFileSync(f.path, readFileSync(f.path, 'utf8').replace('mc.example.net', 'mc.example.org'))
  await f.restart()
  expect((await api.overview()).config.domain).toBe('mc.example.org')
})
