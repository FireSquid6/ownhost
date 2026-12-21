import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { version } from '../../package.json'
import type { Action, Args } from '../common/index'

const entry = fileURLToPath(new URL('./index.ts', import.meta.url))
const testPassword = 'fixture-password'
const token = 'fixture-token'
const token2 = 'fixture-second-token'
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('OWNHOST_')))
let dir: string
let socket: Bun.Server<unknown>
let network: Bun.Server<unknown>
let requests: { action: Action; args: Args }[]
let upload: ArrayBuffer
let uploads: Args[]
let config: Args
let jobAction: Action
let executions: number
let autoFinish: boolean
let authorized: boolean
let subscribers: Set<ReadableStreamDefaultController<string>>
let ready: ReturnType<typeof Promise.withResolvers<void>>
let livePeer: ReturnType<typeof Promise.withResolvers<Bun.ServerWebSocket<unknown>>>
const bytes = Uint8Array.from({ length: 65536 }, (_, index) => index % 256)

const response = (value: unknown, status = 200) => Response.json(value, { status })
const job = (state: string, message = 'fixture') => ({
  id: 'fixture-job',
  action: jobAction,
  state,
  progress: state === 'queued' ? 0 : state === 'running' ? 10 : 100,
  message,
  createdAt: 1,
})

async function fetchFixture(request: Request, local: boolean) {
  const url = new URL(request.url)
  if (url.pathname === '/api/login') {
    const { email, password, browser, code } = await request.json()
    if (password !== testPassword || browser) return response({ error: 'Unauthorized' }, 401)
    if (email === 'second@test.invalid' && code === 'FIXTURE001') return response({ token: token2 })
    return response({ token })
  }
  const bearer = request.headers.get('authorization')
  if (!local && (!authorized || ![token, token2].some((value) => bearer === `Bearer ${value}`))) {
    return response({ error: 'Unauthorized' }, 401)
  }
  if (url.pathname === '/api/overview')
    return response({
      host: { name: local ? 'unix' : bearer === `Bearer ${token}` ? 'remote' : 'second' },
    })
  if (url.pathname === '/api/events') {
    return new Response(
      new ReadableStream<string>({
        start(controller) {
          subscribers.add(controller)
          controller.enqueue('{"type":"change"}\n')
          ready.resolve()
        },
      }),
    )
  }
  if (url.pathname === '/api/transfer') {
    if (request.method === 'PUT') {
      uploads.push(JSON.parse(url.searchParams.get('args')!))
      upload = await request.arrayBuffer()
      return new Response(null, { status: 204 })
    }
    expect(JSON.parse(url.searchParams.get('args')!)).toEqual({ id: 'survival', path: 'data/mod.jar' })
    return new Response(bytes)
  }
  const { action, args } = await request.json()
  requests.push({ action, args })
  switch (action) {
    case 'config.get':
    case 'servers.get':
      return response({ result: config })
    case 'config.apply':
    case 'servers.apply':
      config = args.config
      return response({ result: config })
    case 'sessions.revoke':
      authorized = false
      return response({ result: null })
    case 'java.list':
      return response({
        result: [{ major: 21, version: '21.0.1', path: '/java', users: ['pack'] }],
      })
    case 'cache.info':
      return response({ result: { bytes: 100, files: 2 } })
    case 'modrinth.search':
      return response({
        result: [{ id: 'pack-id', slug: 'pack', title: 'Pack', description: 'Test' }],
      })
    case 'servers.start':
    case 'software.install':
    case 'java.install':
      jobAction = action
      return response({ result: job('queued') })
    case 'jobs.get':
      if (args.id === 'failed') return response({ result: job('failed', 'Fixture failure') })
      if (++executions > 1) return response({ result: job('succeeded') })
      await ready.promise
      if (autoFinish) for (const peer of subscribers) peer.enqueue('{"type":"change"}\n')
      return response({ result: job('running') })
    case 'console.logs':
      return response({ result: ['\u001b[31mhello λ\u001b[0m'] })
    default:
      return response({ result: null })
  }
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ownhost-cli-'))
  requests = []
  uploads = []
  config = { proxy: { enabled: false }, http: [{ hostname: 'old' }] }
  executions = 0
  jobAction = 'servers.start'
  autoFinish = true
  authorized = true
  ready = Promise.withResolvers<void>()
  livePeer = Promise.withResolvers()
  subscribers = new Set()
  socket = Bun.serve({
    unix: join(dir, 'ownhost.sock'),
    fetch: (request) => fetchFixture(request, true),
  })
  network = Bun.serve<unknown>({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request, server) {
      if (new URL(request.url).pathname !== '/api/live') return fetchFixture(request, false)
      if (request.headers.get('authorization') !== `Bearer ${token}`)
        return response({ error: 'Unauthorized' }, 401)
      if (!server.upgrade(request, { data: {} })) return response({ error: 'Upgrade required' }, 400)
    },
    websocket: {
      open(peer) {
        peer.send('{"type":"change"}')
        livePeer.resolve(peer)
      },
      message() {},
    },
  })
})

afterEach(async () => {
  await Promise.all([socket.stop(true), network.stop(true)])
  await rm(dir, { recursive: true, force: true })
})

function spawn(args: string[], input?: string | Uint8Array<ArrayBuffer>, extraEnv?: Record<string, string>) {
  return Bun.spawn([process.execPath, entry, ...args], {
    env: { ...env, OWNHOST_CONFIG_DIR: join(dir, 'cli-config'), OWNHOST_DATA_DIR: dir, ...extraEnv },
    stdin: input === undefined ? 'ignore' : new Blob([input]),
    stdout: 'pipe',
    stderr: 'pipe',
  })
}

async function capture(proc: ReturnType<typeof spawn>) {
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { out, err, code }
}
const cli = (...args: string[]) => capture(spawn(args))

async function json(...args: string[]) {
  const { out, err, code } = await cli(...args, '--json')
  if (code !== 0) throw new Error(err)
  expect(err).toBe('')
  return JSON.parse(out)
}

test('proxy tls is local, requires consent, and gives credentials only to the DNS client', async () => {
  const credentials = join(dir, 'dns.env')
  await writeFile(credentials, 'DO_AUTH_TOKEN=fixture-secret', { mode: 0o600 })
  await writeFile(join(dir, 'lego'), `#!/bin/sh\nprintf '%s\\n' "$@" > args\n`, { mode: 0o700 })
  const args = [
    'proxy',
    'tls',
    '--dns',
    'digitalocean',
    '--email',
    'ops@example.org',
    '--credentials',
    credentials,
    '--json',
  ]
  const invoke = (...flags: string[]) => capture(spawn([...args, ...flags], undefined, { PATH: dir }))
  config = { ...config, domain: 'mc.example.org' }
  expect((await invoke('--accept-tos')).err).toContain('--local')
  expect((await invoke('--local')).err).toContain('--accept-tos')
  expect(requests).toEqual([])
  const result = await invoke('--local', '--accept-tos')
  expect(result.code).toBe(0)
  expect(JSON.parse(result.out)).toEqual({
    certFile: '.acme/certificates/mc.example.org.crt',
    keyFile: '.acme/certificates/mc.example.org.key',
  })
  const command = await readFile(join(dir, '.acme/args'), 'utf8')
  expect(command).toContain(`--env-file\n${credentials}\n`)
  expect(command).toContain('--domains\n*.mc.example.org\n')
  expect((await invoke('--local', '--accept-tos')).code).toBe(0)
  expect(requests.filter((request) => request.action === 'config.apply')).toHaveLength(1)
  expect(JSON.stringify([requests, command, result])).not.toContain('fixture-secret')
})

test('standalone help, EULA gate, local socket and no partial-remote fallback', async () => {
  expect((await cli('--version')).out.trim()).toBe(version)
  expect((await cli('--help')).out).toContain('runtime')
  expect((await cli('init', '--json')).code).toBe(2)
  expect((await json('status')).host.name).toBe('unix')
  const failure = await capture(spawn(['status', '--json'], undefined, { OWNHOST_TOKEN: token }))
  expect(failure).toMatchObject({ out: '', code: 2 })
  expect(JSON.parse(failure.err).error.message).toContain('both')
  expect((await cli('files', 'delete', 'survival', 'data', '--json')).code).toBe(2)
  expect(requests).toEqual([])
})

test('remote login, named/default selection, protected credentials, recovery and logout', async () => {
  const url = network.url.origin
  const args = ['--url', url, '--password-file', '-', '--json']
  const defaultLogin = await capture(
    spawn(['login', '--email', 'admin@test.invalid', ...args], testPassword + '\n'),
  )
  expect(defaultLogin).toMatchObject({ code: 0, err: '' })
  expect(defaultLogin.out).not.toContain(token)
  expect((await stat(join(dir, 'cli-config'))).mode & 0o777).toBe(0o700)
  expect((await stat(join(dir, 'cli-config', 'profile-default.json'))).mode & 0o777).toBe(0o600)
  const second = await capture(
    spawn(
      ['login', '--profile', 'other', '--email', 'second@test.invalid', '--code', 'FIXTURE001', ...args],
      testPassword,
    ),
  )
  expect(second.code).toBe(0)
  expect((await json('status')).host.name).toBe('remote')
  expect((await json('status', '--profile', 'other')).host.name).toBe('second')
  await json('profiles', 'use', 'other')
  expect((await json('status')).host.name).toBe('second')
  expect((await json('status', '--local')).host.name).toBe('unix')
  expect(JSON.stringify(await json('profiles', 'list'))).not.toContain(token)
  expect((await json('logout')).revoked).toBe(true)
  expect((await cli('status', '--json')).code).toBe(2)
  const denied = await capture(
    spawn(['status', '--json'], undefined, { OWNHOST_URL: url, OWNHOST_TOKEN: token2 }),
  )
  expect(denied).toMatchObject({ out: '', code: 3 })
})

test('apply YAML stdin, edit a nested field, reject prototype keys and keep bytes of invalid input out of API', async () => {
  const applied = await capture(
    spawn(['config', 'apply', '-f', '-', '--json'], 'proxy: { enabled: true }\nhttp: [{ hostname: old }]\n'),
  )
  expect(applied.code).toBe(0)
  await json('config', 'set', 'http.0.hostname', 'new')
  expect(await json('config', 'export')).toEqual({
    proxy: { enabled: true },
    http: [{ hostname: 'new' }],
  })
  expect((await cli('config', 'set', '__proto__.danger', 'true', '--json')).code).toBe(2)
  expect((await capture(spawn(['config', 'apply', '-f', '-', '--json'], '['))).code).toBe(2)
  expect(requests.filter(({ action }) => action === 'config.apply')).toHaveLength(2)
})

test('job wait uses live notification, detach performs no read, failure reports result and exit code', async () => {
  expect((await json('servers', 'start', 'survival', '--detach')).state).toBe('queued')
  expect(requests).toHaveLength(1)
  const completed = await cli('servers', 'start', 'survival', '--json')
  expect(completed).toMatchObject({ code: 0, err: '' })
  expect(JSON.parse(completed.out).state).toBe('succeeded')
  const failed = await cli('jobs', 'wait', 'failed', '--follow', '--json')
  expect(failed.code).toBe(4)
  expect(JSON.parse(failed.out).state).toBe('failed')
  expect(JSON.parse(failed.err).error.message).toBe('Fixture failure')
})

test('empty targets, launch configuration and software job progress', async () => {
  await json('servers', 'create', 'empty')
  await json('templates', 'create', 'pack')
  const launch = '{mode: custom, executable: /bin/echo, args: ["{port}"]}'
  await json('servers', 'set', 'empty', 'launch', launch)
  expect((await json('servers', 'get', 'empty')).launch).toEqual({
    mode: 'custom',
    executable: '/bin/echo',
    args: ['{port}'],
  })
  const minecraft = '1.21.1'
  const result = await cli('software', 'install', 'empty', 'paper', '--minecraft', minecraft)
  expect(result.code).toBe(0)
  expect(result.err).toContain('[##------------------] 10% running')
  expect(result.err).toContain('[####################] 100% succeeded')
  expect(result.out).toContain('state: succeeded')
  expect(requests).toContainEqual({ action: 'servers.create', args: { id: 'empty' } })
  expect(requests).toContainEqual({ action: 'templates.create', args: { id: 'pack' } })
  expect(requests).toContainEqual({
    action: 'software.install',
    args: { id: 'empty', software: { type: 'paper', minecraftVersion: minecraft } },
  })
})

test('Java update jobs, Java removal and cache controls', async () => {
  expect(await json('java', 'list', '--check')).toEqual([
    { major: 21, version: '21.0.1', path: '/java', users: ['pack'] },
  ])
  expect((await json('java', 'install', '21', '--update', '--detach')).action).toBe('java.install')
  expect((await cli('java', 'install', '0', '--json')).code).toBe(2)
  expect((await cli('java', 'remove', '21', '--json')).code).toBe(2)
  await json('java', 'remove', '17', '--yes')
  expect(await json('cache', 'info')).toEqual({ bytes: 100, files: 2 })
  expect((await cli('cache', 'clear', '--json')).code).toBe(2)
  await json('cache', 'clear', '--yes')
  expect(requests).toEqual([
    { action: 'java.list', args: { check: true } },
    { action: 'java.install', args: { major: 21, update: true } },
    { action: 'java.remove', args: { major: 17 } },
    { action: 'cache.info', args: {} },
    { action: 'cache.clear', args: {} },
  ])
})

test('Modrinth browsing, URL selection, existing file and local upload outside data', async () => {
  expect((await json('modrinth', 'search'))[0].slug).toBe('pack')
  await json('modrinth', 'search', 'synthetic pack')
  const project = 'https://modrinth.com/modpack/pack'
  const install = ['software', 'install', 'pack', 'modrinth', '--template', '--detach']
  await json(...install, '--project', project, '--version', 'version-id')
  await json('software', 'install', 'survival', 'modrinth', '--file', 'pack.mrpack', '--detach')
  const installed = await capture(spawn([...install, '--upload', '-', '--json'], bytes))
  expect(installed).toMatchObject({ code: 0, err: '' })
  expect(JSON.parse(installed.out).action).toBe('software.install')
  expect(uploads).toEqual([
    { id: 'pack', template: true, path: expect.stringMatching(/^install-[\w-]+\.mrpack$/) },
  ])
  expect(new Uint8Array(upload)).toEqual(bytes)
  expect(requests).toEqual([
    { action: 'modrinth.search', args: { query: '' } },
    { action: 'modrinth.search', args: { query: 'synthetic pack' } },
    {
      action: 'software.install',
      args: {
        id: 'pack',
        template: true,
        software: { type: 'modrinth', project, version: 'version-id' },
      },
    },
    {
      action: 'software.install',
      args: { id: 'survival', software: { type: 'modrinth', file: 'pack.mrpack' } },
    },
    {
      action: 'software.install',
      args: {
        id: 'pack',
        template: true,
        software: { type: 'modrinth', file: uploads[0].path },
      },
    },
  ])
})

test('rejects invalid software inputs before any job or upload', async () => {
  for (const args of [
    ['unknown'],
    ['fabric'],
    ['vanilla', '--minecraft', '1.21', '--project', 'pack'],
    ['modrinth'],
    ['modrinth', '--project', 'pack', '--upload', '-'],
    ['modrinth', '--minecraft', 'invalid/version', '--upload', '-'],
    ['modrinth', '--upload', join(dir, 'missing.mrpack')],
  ]) {
    expect((await cli('software', 'install', 'survival', ...args, '--json')).code).toBe(2)
  }
  expect(requests).toEqual([])
  expect(uploads).toEqual([])
})

test('binary download and streamed stdin upload preserve bytes, console replay emits clean JSONL', async () => {
  const path = join(dir, 'file.bin')
  expect(await json('files', 'download', 'survival', 'data/mod.jar', '-o', path)).toEqual({ path })
  expect(new Uint8Array(await Bun.file(path).arrayBuffer())).toEqual(bytes)
  const result = await capture(
    spawn(['files', 'upload', 'template', 'data/mod.jar', '-', '--template', '--json'], bytes),
  )
  expect(result).toMatchObject({ code: 0, err: '' })
  expect(new Uint8Array(upload)).toEqual(bytes)
  expect(await json('logs', 'survival')).toEqual({ server: 'survival', line: 'hello λ' })
})

test('remote logs follow uses an authenticated WebSocket and ends on revocation', async () => {
  const proc = spawn(['logs', 'survival', '--follow', '--json'], undefined, {
    OWNHOST_URL: network.url.origin,
    OWNHOST_TOKEN: token,
  })
  try {
    const peer = await livePeer.promise
    peer.send('{"type":"log","server":"another","line":"not our server"}')
    peer.send('{"type":"log","server":"survival","line":"live"}')
    const reader = proc.stdout.getReader()
    const decoder = new TextDecoder()
    let out = ''
    while (!out.includes('"line":"live"')) {
      const next = await reader.read()
      if (next.done) throw new Error('Log reader closed before receiving the live line.')
      out += decoder.decode(next.value, { stream: true })
    }
    peer.close(1008, 'Unauthorized')
    expect(
      out
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line).line),
    ).toEqual(['hello λ', 'live'])
    expect(await proc.exited).toBe(3)
    expect(JSON.parse(await new Response(proc.stderr).text()).error.code).toBe(3)
  } finally {
    proc.kill()
  }
})

test('console forwards piped lines verbatim and exits on EOF without stopping the server', async () => {
  const result = await capture(spawn(['console', 'survival', '--json'], '/say hi λ\nlist\n'))
  expect(result).toMatchObject({ code: 0, err: '' })
  expect(JSON.parse(result.out)).toEqual({ server: 'survival', line: 'hello λ' })
  expect(
    requests.filter((record) => record.action === 'console.send').map((record) => record.args.command),
  ).toEqual(['/say hi λ', 'list'])
})
