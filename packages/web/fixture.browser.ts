import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import type { Page } from 'playwright-core'
import { configSchema, launchSchema, serverSchema, softwareSchema } from '../common/index.ts'
import type { Action, Args, JavaEntry, Job, Snapshot, Software, Status } from '../common/index.ts'

const now = Date.UTC(2026, 11, 17, 16)
const config = configSchema.parse({
  eulaAccepted: true,
  domain: 'mc.example.test',
  backupDestinations: { vault: { type: 'local', path: '/fixture', passwordFile: '/fixture-password' } },
  backups: { destinations: ['vault'] },
})
const servers = [
  ['survival', 'Survival', 'running', 4, 8192],
  ['creative', 'Creative', 'running', 2, 4096],
  ['skyblock', 'Skyblock', 'starting', undefined, 6144],
  ['modded', 'Modded', 'failed', undefined, 8192],
  ['hardcore', 'Hardcore', 'stopped', undefined, 3072],
  ['build', 'Build Lab', 'stopped', undefined, 2048],
] as const
const state: Snapshot = {
  config,
  servers: servers.map(([id, name, status, players, memoryMB], index) => ({
    id,
    status,
    players,
    maxPlayers: players ? 20 : undefined,
    cpu: players ? 8 + index * 2 : undefined,
    memoryMB: players ? memoryMB - 500 : undefined,
    config: serverSchema.parse({ name, memoryMB, minecraft: { hostname: id, port: 25566 + index } }),
  })),
  host: {
    name: 'fixture-host',
    cpu: 28,
    memoryMB: 19456,
    totalMemoryMB: 32768,
    diskGB: 428,
    totalDiskGB: 960,
    uptime: 18 * 86400 + 6 * 3600,
    proxy: 'disabled',
  },
  templates: ['fabric'],
  jobs: [
    {
      id: 'job-backup',
      server: 'survival',
      action: 'backups.create',
      state: 'running',
      progress: 64,
      message: 'Uploading to vault',
      createdAt: now,
    },
    {
      id: 'job-failed-backup',
      server: 'creative',
      action: 'backups.create',
      state: 'failed',
      progress: 0,
      message: 'Vault unavailable',
      createdAt: now - 60_000,
    },
  ],
  events: [
    { id: 1, level: 'error', time: now, message: 'Modded failed to become ready', server: 'modded' },
    { id: 2, level: 'info', time: now - 62_000, message: 'Preparing snapshot', server: 'survival' },
  ],
  nextBackups: { survival: now + 1_800_000, creative: now + 3_600_000 },
}
const files = new Map([
  ['data/hello.txt', 'Fixture file\n'],
  ['data/server.properties', 'white-list=false\n'],
])
const consoleInputs: string[] = []
const emptyData = new Set(['build', 'fabric'])
const templateConfig = new Map([['fabric', { memoryMB: 4096, launch: launchSchema.parse({}) }]])
const packUploads = new Map<string, Uint8Array>()
const installs = new Map<string, { id: string; template: boolean; software: Software }>()
const java = new Map<number, JavaEntry>([
  [
    17,
    {
      major: 17,
      version: '17.0.17',
      path: '/fixture/java/17/bin/java',
      users: ['template:fabric'],
      bytes: 128 * 1024 * 1024,
    },
  ],
  [21, { major: 21, version: '21.0.8', path: '/fixture/java/21/bin/java', users: [] }],
])
let cache = { bytes: 2 * 1024 * 1024, files: 3 }
let packQuery = ''

function newJob(action: string, target: string | undefined, progress: number, message: string) {
  const job: Job = {
    id: `job-${state.jobs.length}`,
    action,
    server: target,
    state: 'running',
    progress,
    message,
    createdAt: now,
  }
  state.jobs.unshift(job)
  return job
}
let applied = false
let invitationUsed = false
let tokenRevoked = false
const cookie = 'ownhost=fixture-session'
const response = (result: unknown) => Response.json({ result })
const relay = {
  host: 'relay.example.test',
  port: 2222,
  domain: 'play.example.test',
  minecraftPort: 25575,
  httpsPort: 443,
}
const publicKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFixturePublicKeyNotForRealUse'
const installerCommand =
  `curl -fsSL https://firesquid6.github.io/ownhost/install-proxy.sh | sudo sh -s -- --host '${relay.host}' ` +
  `--domain '${relay.domain}' --public-key '${publicKey}'`
const pairingOutput =
  `ownhost-proxy-v1 ${relay.host} ${relay.domain} ${relay.port} ${relay.minecraftPort} ${relay.httpsPort} ` +
  `SHA256:${'A'.repeat(43)} SHA256:${'B'.repeat(42)}A`
const proxyWarning = 'The proxy is outdated.'
let pairingAttempts = 0

async function action(name: Action, args: Args, signalChange: () => void) {
  const instance = state.servers.find((server) => server.id === args.id)!
  switch (name) {
    case 'servers.start':
    case 'servers.stop':
    case 'servers.restart': {
      instance.status = name === 'servers.stop' ? 'stopped' : 'running'
      signalChange()
      return response(state.jobs[0])
    }
    case 'config.get':
      return response(state.config)
    case 'config.apply':
      state.config = configSchema.parse(args.config)
      if (!state.config.proxy.enabled) {
        state.host.proxy = 'disabled'
        delete state.host.proxyVersion
        delete state.host.proxyWarning
      }
      applied = true
      signalChange()
      return response(state.config)
    case 'proxy.prepare':
      assert.deepEqual(args, { host: relay.host, domain: relay.domain })
      return response({ command: installerCommand, publicKey })
    case 'proxy.pair':
      pairingAttempts++
      if (args.pairing !== pairingOutput)
        return Response.json({ error: 'Invalid proxy pairing output' }, { status: 400 })
      state.config.domain = relay.domain
      state.config.proxy = {
        enabled: true,
        exposeAdmin: false,
        host: relay.host,
        port: relay.port,
        minecraftPort: relay.minecraftPort,
        keyFile: '/fixture/proxy-key',
        hostKey: 'fixture-host-key',
      }
      state.host.proxy = 'disconnected'
      signalChange()
      return response(relay)
    case 'hosted.start':
      assert.equal(state.config.proxy.enabled, false)
      state.hosted = { status: 'waiting', code: 'LOCAL-CODE' }
      state.host.proxy = 'disconnected'
      signalChange()
      return response(null)
    case 'hosted.refresh':
      assert.equal(state.hosted?.status, 'waiting')
      state.hosted = { status: 'linked', plan: 'free', routes: [] }
      state.host.proxy = 'connected'
      signalChange()
      return response(null)
    case 'hosted.publish':
      assert(state.hosted?.status === 'linked')
      assert.deepEqual(args, { id: 'survival', world: 'survival' })
      state.hosted.routes = [{ serverId: 'survival', kind: 'free', hostname: 'green-hill.free.ownhost.dev' }]
      signalChange()
      return response(null)
    case 'hosted.unpublish':
      assert(state.hosted?.status === 'linked')
      assert.deepEqual(args, { id: 'survival' })
      state.hosted.routes = []
      signalChange()
      return response(null)
    case 'hosted.unlink':
      delete state.hosted
      state.host.proxy = 'disabled'
      signalChange()
      return response(null)
    case 'servers.create': {
      const id = String(args.id)
      const source = templateConfig.get(String(args.template))
      const config = serverSchema.parse({ ...source, name: args.name ?? id, minecraft: { port: 25588 } })
      state.servers.push({ id, config, status: 'stopped' })
      if (!source) emptyData.add(id)
      signalChange()
      return response(config)
    }
    case 'templates.create': {
      const id = String(args.id)
      const config = { memoryMB: 2048, launch: launchSchema.parse({}) }
      templateConfig.set(id, config)
      state.templates.push(id)
      emptyData.add(id)
      signalChange()
      return response(config)
    }
    case 'servers.get':
      return response(instance.config)
    case 'servers.apply':
      instance.config = serverSchema.parse(args.config)
      signalChange()
      return response(null)
    case 'templates.get':
      return response(templateConfig.get(String(args.id)))
    case 'software.install': {
      const id = String(args.id)
      assert(emptyData.has(id))
      const software = softwareSchema.parse(args.software)
      if (software.file) assert(packUploads.has(`${id}:${software.file}`))
      const job = newJob(name, id, 35, 'Downloading server software')
      installs.set(job.id, { id, template: args.template === true, software })
      signalChange()
      return response(job)
    }
    case 'modrinth.search':
      packQuery = String(args.query)
      return response(
        packQuery === '' || packQuery === 'adventure'
          ? [
              {
                id: 'pack1',
                slug: 'fixture-adventure',
                title: 'Fixture Adventure',
                description: 'A fixture modpack',
              },
            ]
          : [],
      )
    case 'java.list':
      return response(
        [...java.values()].map((entry) =>
          args.check && entry.major === 21 && entry.version === '21.0.8'
            ? { ...entry, update: '21.0.9' }
            : entry,
        ),
      )
    case 'java.install': {
      const major = Number(args.major)
      assert(major === 25 || (major === 21 && args.update === true))
      const job = newJob(name, undefined, 45, `Downloading Java ${major}`)
      signalChange()
      return response(job)
    }
    case 'java.remove':
      assert.equal(java.get(Number(args.major))?.users.length, 0)
      java.delete(Number(args.major))
      signalChange()
      return response(null)
    case 'cache.info':
      return response(cache)
    case 'cache.clear':
      cache = { bytes: 0, files: 0 }
      return response(null)
    case 'jobs.get':
      return response(state.jobs.find((job) => job.id === args.id))
    case 'console.logs':
      return response([
        ...Array.from({ length: 80 }, (_, index) => `Log line ${index + 1}`),
        '[Server] Fixture ready',
      ])
    case 'console.send':
      consoleInputs.push(String(args.command))
      return response(true)
    case 'files.list':
      return response(
        args.path !== 'data'
          ? [{ name: 'data', directory: true, size: 0 }]
          : emptyData.has(String(args.id))
            ? args.template
              ? []
              : [{ name: 'eula.txt', directory: false, size: 10 }]
            : [...files].map(([path, text]) => ({
                name: path.slice(5),
                directory: false,
                size: text.length,
              })),
      )
    case 'properties.get':
      return response({ 'white-list': 'false' })
    case 'players.list':
      return response([])
    case 'backups.list':
      return response([
        {
          id: 'aaaabbbbcccc',
          time: new Date(now + 60_000).toISOString(),
          destination: 'vault',
          tags: ['ownhost-safety', 'ownhost-pin'],
          paths: ['data/world'],
        },
        {
          id: 'abcdef012345',
          time: new Date(now).toISOString(),
          destination: 'vault',
          tags: [],
          paths: ['data/world'],
        },
      ])
    case 'backups.restore': {
      assert.deepEqual(args, {
        id: 'survival',
        destination: 'vault',
        snapshot: 'abcdef012345',
        yes: true,
        newId: 'recovery',
      })
      const job = newJob(name, 'survival', 100, 'Completed')
      Object.assign(job, { state: 'succeeded', result: { id: 'recovery', snapshot: 'abcdef012345' } })
      signalChange()
      return response(job)
    }
    case 'backups.browse':
      return response([{ path: 'data/world/level.dat', type: 'file', size: 14 }])
    case 'backups.preview':
      return response({ include: ['data/world'], exclude: ['data/logs'] })
    case 'users.list':
      return response([{ id: 'admin', email: 'admin@example.test' }])
    case 'users.invite':
      return response({ code: 'ABCDEF1234', expiresAt: now + 15 * 60_000 })
    case 'sessions.list':
      return response([{ id: 'browser', name: 'Browser', email: 'admin@example.test', createdAt: now }])
    case 'sessions.revoke':
      return Response.json(
        { result: null },
        { headers: { 'set-cookie': 'ownhost=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' } },
      )
    case 'tokens.list':
      return response(
        tokenRevoked ? [] : [{ id: 'key', name: 'CI fixture', email: 'admin@example.test', createdAt: now }],
      )
    case 'tokens.create':
      return response({ token: 'fixture-one-time-token' })
    case 'tokens.revoke':
      tokenRevoked = true
      return response(true)
    default:
      return Response.json({ error: `No fixture for ${name}` }, { status: 400 })
  }
}

const html = Bun.file(new URL('./dist/index.html', import.meta.url))
assert(await html.exists(), 'Build packages/web/dist/index.html first')
const fixture = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request, server) {
    const url = new URL(request.url)
    if (url.pathname === '/') return new Response(html, { headers: { 'content-type': 'text/html' } })
    if (url.pathname === '/api/login') {
      const body = (await request.json()) as {
        email: string
        password: string
        browser: boolean
        code?: string
      }
      const invited = body.email === 'invite@example.test' && body.code === 'ABCDEF1234' && !invitationUsed
      if (
        body.browser &&
        body.password === 'fixture-password' &&
        (body.email === 'admin@example.test' || invited)
      ) {
        if (invited) invitationUsed = true
        return Response.json(
          {},
          { headers: { 'set-cookie': `${cookie}; HttpOnly; SameSite=Strict; Path=/` } },
        )
      }
    }
    if (!request.headers.get('cookie')?.includes(cookie))
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    if (url.pathname === '/api/overview') return Response.json(state)
    if (url.pathname === '/api/live' && server.upgrade(request)) return undefined
    if (url.pathname === '/api/transfer') {
      const args = JSON.parse(url.searchParams.get('args') ?? '{}') as Args
      const path = String(args.path)
      if (request.method === 'PUT') {
        if (path.endsWith('.mrpack')) {
          assert.match(path, /^modpack-[\da-f]+\.mrpack$/)
          packUploads.set(`${args.id}:${path}`, new Uint8Array(await request.arrayBuffer()))
        } else files.set(path, await request.text())
        return new Response(null, { status: 204 })
      }
      if (files.has(path))
        return new Response(files.get(path), {
          headers: { 'content-disposition': 'attachment; filename="hello.txt"' },
        })
      return new Response('Not found', { status: 404 })
    }
    if (url.pathname === '/api/call') {
      const body = (await request.json()) as { action: Action; args: Args }
      return action(body.action, body.args, () => server.publish('fixture', '{"type":"change"}'))
    }
    return new Response('Not found', { status: 404 })
  },
  websocket: {
    open(socket) {
      socket.subscribe('fixture')
    },
    message() {},
  },
})

function publishChange() {
  fixture.publish('fixture', '{"type":"change"}')
}

function finishInstall(software: Software) {
  const job = state.jobs.find((job) => job.action === 'software.install' && job.state === 'running')!
  const record = installs.get(job.id)!
  assert.deepEqual(record.software, software)
  const config = record.template
    ? templateConfig.get(record.id)!
    : state.servers.find((server) => server.id === record.id)!.config
  config.launch = launchSchema.parse({ minecraftVersion: software.minecraftVersion ?? '1.21.1' })
  emptyData.delete(record.id)
  Object.assign(job, { state: 'succeeded', progress: 100, message: 'Software installed' })
  publishChange()
}

async function checkProgress(page: Page, label: string, progress: number) {
  await page.getByText(label, { exact: true }).waitFor()
  await page.locator(`progress[aria-label="Job progress"][value="${progress}"]`).waitFor()
}

async function checkWidth(page: Page, width: number, view: string) {
  await page.setViewportSize({ width, height: 850 })
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    `${view} widened at ${width}px`,
  )
}

async function testSoftware(page: Page) {
  const automatic = newJob('servers.start', 'skyblock', 22, 'Provisioning Java for automatic start')
  publishChange()
  await checkProgress(page, automatic.message, 22)
  Object.assign(automatic, { state: 'succeeded', progress: 100, message: 'Server started' })
  state.servers.find((server) => server.id === 'skyblock')!.status = 'running'
  publishChange()

  await page.getByRole('link', { name: 'New server' }).click()
  await page.getByLabel('Server ID').fill('fresh')
  await page.getByRole('button', { name: 'Create server', exact: true }).click()
  await page.getByRole('heading', { name: 'Install software' }).waitFor()
  await page.getByLabel('Distribution').selectOption('paper')
  await page.getByLabel('Minecraft version', { exact: true }).fill('1.21.1')
  await page.getByLabel('Build or loader version (optional)').fill('128')
  await page.getByRole('button', { name: 'Install software' }).click()
  await checkProgress(page, 'Downloading server software', 35)
  finishInstall({ type: 'paper', minecraftVersion: '1.21.1', version: '128' })
  await page.getByText('Software installed', { exact: true }).waitFor()
  await page.getByText('The data directory is not empty.').waitFor()
  await page.getByRole('link', { name: 'Edit launch settings' }).click()
  const editor = page.getByRole('textbox', { name: 'launch.yaml editor' })
  assert.match(await editor.innerText(), /minecraftVersion: 1\.21\.1/)
  const javaMode = page.getByLabel('Java selection')
  await javaMode.getByRole('option', { name: 'Automatic (Java 21)' }).waitFor({ state: 'attached' })
  await page.clock.runFor(5600)
  await checkWidth(page, 390, 'Launch settings')
  if (screenshots) await page.screenshot({ path: `${screenshots}/launch-390.png`, fullPage: true })
  await editor.fill(
    '# Keep my draft\nmode: custom\nminecraftVersion: 1.20.4\nexecutable: /fixture/bin/wrapper\nargs: ["{port}"]\n',
  )
  await javaMode.getByRole('option', { name: 'Automatic (Java 17)' }).waitFor({ state: 'attached' })
  await javaMode.selectOption('external')
  await page.getByLabel('External Java path').fill('/fixture/jdk/bin/java')
  await page.getByRole('button', { name: 'Set Java in draft' }).click()
  assert.match(await editor.innerText(), /javaPath: \/fixture\/jdk\/bin\/java/)
  await javaMode.selectOption('managed')
  await page.getByLabel('Managed Java major', { exact: true }).fill('25')
  await page.getByRole('button', { name: 'Set Java in draft' }).click()
  const draft = await editor.innerText()
  assert.doesNotMatch(draft, /javaPath:/)
  assert.match(draft, /# Keep my draft/)
  assert.match(draft, /java: 25/)
  await page.getByRole('button', { name: 'Apply launch settings' }).click()
  await page.getByText('launch.yaml applied.').waitFor()
  assert.equal(
    state.servers.find((server) => server.id === 'fresh')?.config.launch.executable,
    '/fixture/bin/wrapper',
  )
  assert.deepEqual(state.servers.find((server) => server.id === 'fresh')?.config.launch.args, ['{port}'])

  await page.getByRole('link', { name: 'Templates', exact: true }).click()
  await page.getByRole('button', { name: 'New template' }).click()
  await page.getByLabel('Template ID').fill('adventure')
  await page.getByRole('button', { name: 'Create template' }).click()
  await page.getByLabel('Distribution').selectOption('modrinth')
  const selectPack = { name: 'Select Fixture Adventure' }
  await page.getByRole('list', { name: 'Popular Modrinth packs' }).getByRole('button', selectPack).waitFor()
  await page.getByLabel('Find a Modrinth pack').fill('adventure')
  await page.getByRole('button', { name: 'Search packs' }).click()
  await page.getByRole('list', { name: 'Search results' }).getByRole('button', selectPack).click()
  assert.equal(packQuery, 'adventure')
  const project = page.getByLabel('Modrinth project slug, ID or URL')
  assert.equal(await project.inputValue(), 'fixture-adventure')
  await project.fill('https://modrinth.com/modpack/fixture-adventure')
  await page.getByLabel('Version ID (optional)').fill('version1')
  await page.clock.runFor(5600)
  for (const width of [390, 320]) {
    await checkWidth(page, width, 'Modrinth workflow')
    if (screenshots) await page.screenshot({ path: `${screenshots}/modrinth-${width}.png`, fullPage: true })
  }
  await page.getByRole('button', { name: 'Install software' }).click()
  await checkProgress(page, 'Downloading server software', 35)
  assert.equal([...installs.values()].at(-1)?.template, true)
  finishInstall({
    type: 'modrinth',
    project: 'https://modrinth.com/modpack/fixture-adventure',
    version: 'version1',
  })

  await page.getByRole('link', { name: 'Overview', exact: true }).click()
  await page.getByRole('link', { name: 'Build Lab', exact: true }).click()
  await page.getByRole('link', { name: 'Software', exact: true }).click()
  await page.getByLabel('Distribution').selectOption('modrinth')
  await page.getByLabel('Modpack source').selectOption('file')
  const bytes = Buffer.from([0x50, 0x4b, 0, 0xff])
  await page.getByLabel('Modpack archive (.mrpack)').setInputFiles({
    name: 'local.mrpack',
    mimeType: 'application/zip',
    buffer: bytes,
  })
  await page.getByRole('button', { name: 'Install software' }).click()
  await checkProgress(page, 'Downloading server software', 35)
  const uploaded = [...installs.values()].at(-1)?.software.file
  assert(uploaded)
  assert.deepEqual(packUploads.get(`build:${uploaded}`), new Uint8Array(bytes))
  finishInstall({ type: 'modrinth', file: uploaded })
  await page.getByText('Software installed', { exact: true }).waitFor()
}

async function testNetworking(page: Page) {
  const survival = state.servers.find((server) => server.id === 'survival')!
  const address = page.getByLabel('Saved Java join address')
  const enabled = page.getByRole('checkbox', { name: 'Enable public Minecraft' })
  const hostname = page.getByLabel('Minecraft hostname label')
  const save = page.getByRole('button', { name: 'Save networking' })
  const network = page.getByRole('link', { name: 'Network', exact: true })
  const savedAddress = `survival.${relay.domain}:${relay.minecraftPort}`
  const route = page.getByRole('link', { name: `survival.${relay.domain}`, exact: true })

  await network.click()
  await route.click()
  assert.match(page.url(), /tab=networking/)
  await address.waitFor()
  await page.getByText('Server: running', { exact: true }).waitFor()
  await page.getByRole('status').getByText('Proxy connected', { exact: true }).waitFor()
  assert(await enabled.isChecked())
  assert.equal(await hostname.inputValue(), 'survival')
  assert.equal(await address.inputValue(), savedAddress)
  await page.getByText('Join address · Public via relay', { exact: true }).waitFor()
  const headerAddress = page.getByLabel('Join address', { exact: true })
  assert.equal(await headerAddress.inputValue(), savedAddress)
  await hostname.fill('unsaved')
  const headerCopy = headerAddress.locator('..')
  await headerCopy.getByRole('button', { name: 'Copy', exact: true }).click()
  await headerCopy.getByRole('button', { name: 'Copied', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), savedAddress)
  if (screenshots) {
    await page.clock.runFor(5600)
    await page.screenshot({ path: `${screenshots}/networking-1280.png`, fullPage: true })
  }
  await checkWidth(page, 320, 'Server networking')
  if (screenshots) await page.screenshot({ path: `${screenshots}/networking-320.png`, fullPage: true })

  // A change after opening the tab must survive a networking-only save.
  survival.config = serverSchema.parse({
    ...survival.config,
    autostart: true,
    launch: { ...survival.config.launch, jvmArgs: ['-Dfixture=true'] },
    http: [{ hostname: 'map', port: 8123 }],
    backups: { destinations: ['vault'], timeoutSeconds: 45 },
  })
  const original = structuredClone(survival.config)
  const { hostname: _removed, ...privateMinecraft } = original.minecraft
  await enabled.uncheck()
  assert(await hostname.isDisabled())
  await save.click()
  await page.getByText('Public Minecraft is disabled for this server.').waitFor()
  await page.getByText('Join address · Local only', { exact: true }).waitFor()
  assert.equal(await headerAddress.inputValue(), `127.0.0.1:${survival.config.minecraft.port}`)
  assert.deepEqual(survival.config, { ...original, minecraft: privateMinecraft })
  assert.equal(survival.status, 'running')
  await network.click()
  await route.waitFor({ state: 'detached' })
  const mapRoute = await page.getByRole('link', { name: `map.${relay.domain}` }).getAttribute('href')
  assert(mapRoute?.includes('tab=config'))

  await page.goto(`${fixture.url.href}#/server/survival?tab=networking`)
  await enabled.check()
  await hostname.fill('not.a.label')
  await save.click()
  await page
    .getByRole('alert')
    .getByText(/Use 1–63 lowercase/)
    .waitFor()
  assert.deepEqual(survival.config, { ...original, minecraft: privateMinecraft })
  await hostname.fill('new-survival')
  await save.click()
  await address.waitFor()
  assert.equal(await address.inputValue(), `new-survival.${relay.domain}:${relay.minecraftPort}`)
  assert.deepEqual(survival.config, {
    ...original,
    minecraft: { ...privateMinecraft, hostname: 'new-survival' },
  })
  assert.equal(survival.status, 'running')
  state.host.proxy = 'disconnected'
  publishChange()
  await page.getByRole('status').getByText('Proxy disconnected', { exact: true }).waitFor()
  await page.getByText('Public forwarding requires a connected proxy.').waitFor()
  await page.getByText('Public join unavailable: relay disconnected.', { exact: true }).waitFor()
  assert.equal(await headerAddress.inputValue(), `127.0.0.1:${survival.config.minecraft.port}`)
  assert(await address.isVisible())
  state.host.proxy = 'connected'
  publishChange()
  await page.setViewportSize({ width: 1280, height: 800 })
}

async function testProxy(page: Page) {
  await page.getByRole('link', { name: 'Config', exact: true }).click()
  await page.getByRole('link', { name: 'Proxy', exact: true }).click()
  const tabs = page.getByRole('navigation', { name: 'Settings sections' })
  await tabs.locator('a[aria-current="page"]').filter({ hasText: 'Proxy' }).waitFor()
  assert.equal(await tabs.locator('[aria-current="page"]').count(), 1)
  await page.getByLabel('VPS address').fill(relay.host)
  await page.getByLabel('Base domain', { exact: true }).fill(relay.domain)
  await page.getByRole('button', { name: 'Generate installer command' }).click()
  const command = page.getByLabel('VPS installer command')
  await command.waitFor()
  assert.equal(await command.inputValue(), installerCommand)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Copy', exact: true }).click()
  await page.getByRole('button', { name: 'Copied', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), installerCommand)
  await checkWidth(page, 320, 'Proxy pairing')
  if (screenshots) await page.screenshot({ path: `${screenshots}/proxy-pairing-320.png`, fullPage: true })

  const output = page.getByLabel('Pairing output')
  const pair = page.getByRole('button', { name: 'Pair proxy' })
  await output.fill('invalid fixture output')
  await pair.click()
  await page.getByRole('alert').getByText('Invalid proxy pairing output').waitFor()
  assert.equal(await output.inputValue(), 'invalid fixture output')
  await output.fill(` ${pairingOutput} `)
  await pair.click()
  await page.getByText('Proxy settings saved. Check the connection status above.').waitFor()
  await page.getByText('Ownhost retries automatically.', { exact: false }).waitFor()
  assert.equal(await output.inputValue(), '')
  assert.equal(state.config.proxy.exposeAdmin, false)
  assert.equal(state.config.domain, relay.domain)
  await page.getByRole('button', { name: 'Check status' }).click()
  await output.fill(pairingOutput)
  const replacement = page.waitForEvent('dialog').then(async (dialog) => {
    assert.match(dialog.message(), /replaces the active proxy settings/)
    await dialog.dismiss()
  })
  await Promise.all([pair.click(), replacement])
  assert.equal(pairingAttempts, 2)

  await page.getByRole('link', { name: 'Overview', exact: true }).click()
  await page.getByRole('alert').getByText('Public routes are unavailable.', { exact: false }).waitFor()
  Object.assign(state.host, { proxy: 'connected', proxyWarning })
  publishChange()
  await page.getByRole('alert').getByText(proxyWarning).waitFor()
  assert.equal(await page.getByText('Proxy version:', { exact: false }).count(), 0)
  state.host.proxyVersion = '0.1.0'
  publishChange()
  await page.getByText('Proxy version: 0.1.0', { exact: true }).waitFor()
  const updateCommand = 'curl -fsSL https://firesquid6.github.io/ownhost/install-proxy.sh | sudo sh'
  assert.equal(await page.getByLabel('Proxy update command').inputValue(), updateCommand)
  await checkWidth(page, 320, 'Proxy dashboard alert')
  await page.setViewportSize({ width: 1280, height: 800 })
  if (screenshots) await page.screenshot({ path: `${screenshots}/proxy-dashboard-1280.png`, fullPage: true })

  await page.getByRole('link', { name: 'Proxy settings', exact: true }).click()
  await page.getByText('Proxy version: 0.1.0', { exact: true }).waitFor()
  await page.getByRole('alert').getByText(proxyWarning).waitFor()
  await page.getByText(`*.${relay.domain}`, { exact: true }).waitFor()
  assert.equal(await page.getByLabel('Proxy update command').inputValue(), updateCommand)
  if (screenshots) await page.screenshot({ path: `${screenshots}/proxy-settings-1280.png`, fullPage: true })
  await testNetworking(page)
  await page.getByRole('link', { name: 'Proxy settings', exact: true }).click()
  await page.getByRole('button', { name: 'Disable proxy' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Disable proxy' }).click()
  await page.getByRole('status').getByText('Proxy unconfigured').waitFor()
  assert.equal(state.config.proxy.enabled, false)
  assert.equal(state.config.proxy.keyFile, '/fixture/proxy-key')
  assert.equal(state.config.proxy.minecraftPort, relay.minecraftPort)
  assert.deepEqual(state.config.backups.destinations, ['vault'])
}

async function testHosted(page: Page) {
  await page.getByRole('button', { name: 'Link to Ownhost' }).click()
  await page.getByLabel('Link code').waitFor()
  assert.equal(await page.getByLabel('Link code').inputValue(), 'LOCAL-CODE')
  assert.equal(await page.getByRole('link', { name: /Ownhost account/ }).getAttribute('href'), 'https://ownhost.dev/account')
  assert.equal(await page.getByLabel('VPS address').count(), 0)
  await page.getByRole('button', { name: 'Check status' }).click()
  await page.getByText('Free plan', { exact: true }).waitFor()
  await page.goto(`${fixture.url.href}#/server/survival?tab=networking`)
  await page.getByLabel('World label').waitFor()
  assert.equal(await page.getByLabel('World label').inputValue(), 'survival')
  assert.equal(await page.getByLabel('Saved Java join address').count(), 0)
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByLabel('Free Java address').waitFor()
  assert.equal(await page.getByLabel('Join address', { exact: true }).inputValue(), 'green-hill.free.ownhost.dev')
  await page.getByRole('link', { name: 'Network', exact: true }).click()
  await page.getByRole('link', { name: 'green-hill.free.ownhost.dev' }).click()
  await page.getByRole('button', { name: 'Unpublish', exact: true }).click()
  await page.getByText('Join address · Local only', { exact: true }).waitFor()
  await page.getByRole('link', { name: 'Proxy settings', exact: true }).click()
  await page.getByRole('button', { name: 'Unlink', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Unlink', exact: true }).click()
  await page.getByLabel('VPS address').waitFor()
  assert.equal(state.hosted, undefined)
  assert.equal(state.config.proxy.keyFile, '/fixture/proxy-key')
}

async function testJava(page: Page) {
  await page.getByRole('link', { name: 'Manage Java and cache' }).click()
  await page.getByRole('heading', { name: 'Configuration', exact: true }).waitFor()
  const settings = page.getByRole('navigation', { name: 'Settings sections' })
  await settings.locator('a[aria-current="page"]').filter({ hasText: 'Java and cache' }).waitFor()
  assert.match(page.url(), /#\/settings\?tab=java$/)
  const entries = page.locator('.java-entries')
  const java17 = entries.getByRole('listitem').filter({ hasText: 'Java 17' })
  await java17.getByText('Used by: template:fabric').waitFor()
  await java17.getByText('128 MiB', { exact: true }).waitFor()
  assert(await java17.getByRole('button', { name: 'Remove' }).isDisabled())
  await page.getByText('2 MiB', { exact: true }).waitFor()
  assert(await page.getByRole('button', { name: 'Clear cache' }).isEnabled())
  await checkWidth(page, 320, 'Java workflow')
  if (screenshots) await page.screenshot({ path: `${screenshots}/java-320.png`, fullPage: true })
  await page.getByRole('button', { name: 'Check for updates' }).click()
  await page.getByText('Update available: 21.0.9').waitFor()
  await page.getByRole('button', { name: 'Update', exact: true }).click()
  await checkProgress(page, 'Downloading Java 21', 45)
  assert(await page.getByRole('button', { name: 'Clear cache' }).isDisabled())
  java.get(21)!.version = '21.0.9'
  Object.assign(state.jobs[0]!, { state: 'succeeded', progress: 100, message: 'Java updated' })
  publishChange()
  await page.getByText('Java 21 · 21.0.9', { exact: true }).waitFor()
  await page.getByLabel('Java major version').fill('25')
  await page.getByRole('button', { name: 'Install Java' }).click()
  await checkProgress(page, 'Downloading Java 25', 45)
  java.set(25, { major: 25, version: '25.0.1', path: '/fixture/java/25/bin/java', users: [] })
  Object.assign(state.jobs[0]!, { state: 'succeeded', progress: 100, message: 'Java installed' })
  publishChange()
  await page.getByText('Java 25 · 25.0.1', { exact: true }).waitFor()
  await entries
    .getByRole('listitem')
    .filter({ hasText: 'Java 25' })
    .getByRole('button', { name: 'Remove' })
    .click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove Java' }).click()
  await page.getByText('Java 25 · 25.0.1', { exact: true }).waitFor({ state: 'detached' })
  assert(!java.has(25))
  await page.getByRole('button', { name: 'Clear cache' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Clear cache' }).click()
  await page.getByText('0 bytes', { exact: true }).waitFor()
}

const screenshots = process.env.OWNHOST_SCREENSHOTS
if (screenshots) await mkdir(screenshots, { recursive: true })
try {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME ?? 'chromium',
    headless: process.env.OWNHOST_HEADFUL !== '1',
    args: ['--ozone-platform=wayland'],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    page.setDefaultTimeout(8000)
    await page.clock.install({ time: now })
    const errors: Error[] = []
    page.on('pageerror', (error) => errors.push(error))
    const login = async (email: string, password: string) => {
      await page.getByLabel('Email address').fill(email)
      await page.getByLabel('Password', { exact: true }).fill(password)
    }
    await page.goto(fixture.url.href)
    const theme = page.getByRole('button', { name: /Switch to .* theme/ })
    const background = () => page.locator('html').evaluate(root => getComputedStyle(root).backgroundColor)
    await page.getByRole('heading', { name: 'Sign in to Ownhost' }).waitFor()
    await theme.click()
    assert.equal(await background(), 'rgb(40, 40, 40)')
    await page.reload()
    await page.getByRole('heading', { name: 'Sign in to Ownhost' }).waitFor()
    assert.equal(await background(), 'rgb(40, 40, 40)')
    await login('admin@example.test', 'incorrect')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('alert').getByText('Unauthorized').waitFor()
    await login('admin@example.test', 'fixture-password')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor()
    await theme.click()
    assert.equal(await background(), 'rgb(251, 241, 199)')
    const mainNav = page.getByRole('navigation', { name: 'Main navigation' })
    assert.equal(await mainNav.getByRole('link', { name: /^(Servers|Backups|Java)$/ }).count(), 0)
    const scheduled = page.getByRole('link', { name: 'survival', exact: true })
    assert.equal(await scheduled.getAttribute('href'), '/#/server/survival?tab=backups')
    await page.getByText('Proxy unconfigured').waitFor()
    await page.getByText(/Modded failed to become ready/).waitFor()
    const headings = await page.getByRole('heading', { level: 2 }).allTextContents()
    assert(
      headings.indexOf('Needs attention') < headings.indexOf('Servers') &&
        headings.indexOf('Servers') < headings.indexOf('CPU'),
    )
    const attention = page.getByRole('heading', { name: 'Needs attention' }).locator('../..')
    await attention.getByText('Modded · Server failed', { exact: true }).waitFor()
    await attention.getByText('Creative · Backup failed', { exact: true }).waitFor()
    assert.equal(
      await attention.getByRole('link', { name: 'View job' }).getAttribute('href'),
      '/#/jobs/job-failed-backup',
    )
    assert.equal(await attention.getByText('Hardcore', { exact: false }).count(), 0)
    await page.getByText('19 GiB', { exact: true }).waitFor()
    await mainNav.getByRole('link', { name: 'Events' }).click()
    await page.getByLabel('Event server').selectOption('survival')
    await page.getByText('Preparing snapshot').waitFor()
    assert.equal(await page.getByText('Modded failed to become ready').count(), 0)
    await page.getByLabel('Event severity').selectOption('error')
    await page.getByText('No events match these filters.', { exact: true }).waitFor()
    await page.reload()
    await page.getByText('No events match these filters.', { exact: true }).waitFor()
    assert.equal(await page.getByLabel('Event server').inputValue(), 'survival')
    assert.equal(await page.getByLabel('Event severity').inputValue(), 'error')
    await mainNav.getByRole('link', { name: 'Overview' }).click()
    assert.equal(await page.locator('.server-table tbody tr').count(), 6)
    state.host.cpu = 34
    state.host.memoryMB = 20480
    state.host.diskGB = 430
    await page.clock.runFor(5100)
    await page.getByText('34%', { exact: true }).waitFor()
    await page.locator('.metric-cpu polyline').waitFor()
    if (screenshots) await page.screenshot({ path: `${screenshots}/telemetry-1280.png`, fullPage: true })
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 850 })
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        `Page widened at ${width}px`,
      )
      if (screenshots)
        await page.screenshot({ path: `${screenshots}/telemetry-${width}.png`, fullPage: true })
    }
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.getByRole('button', { name: 'stop Survival', exact: true }).click()
    await page.getByRole('button', { name: 'start Survival', exact: true }).waitFor()
    state.servers[0]!.status = 'running' satisfies Status
    fixture.publish('fixture', '{"type":"change"}')
    await page.getByRole('button', { name: 'stop Survival', exact: true }).waitFor()
    await page.getByLabel('Console: Survival', { exact: true }).click()
    await page.getByText('[Server] Fixture ready', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Stop', exact: true }).waitFor()
    await page.getByText('Join address · Local only', { exact: true }).waitFor()
    assert.equal(await page.getByLabel('Join address', { exact: true }).inputValue(), '127.0.0.1:25566')
    const log = page.getByRole('region', { name: 'Recent logs for survival' })
    await log.evaluate((element) => {
      element.scrollTop = 0
    })
    await page.getByText('Not following latest output', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Jump to latest' }).click()
    await page.getByText('Following latest output', { exact: true }).waitFor()
    assert(
      await log.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight <= 8),
    )
    const serverNav = page.getByRole('navigation', { name: 'Server sections' })
    await serverNav.locator('a[aria-current="page"]').filter({ hasText: 'Console' }).waitFor()
    const sidebar = (await serverNav.boundingBox())!
    const consoleInput = page.getByLabel('Minecraft command')
    assert(sidebar.x + sidebar.width < (await consoleInput.boundingBox())!.x)
    await checkWidth(page, 320, 'Server console')
    const copyJoinAddress = page.getByLabel('Join address', { exact: true }).locator('..').getByRole('button')
    assert(
      await copyJoinAddress.evaluate(
        (button) => button.getBoundingClientRect().right <= document.documentElement.clientWidth,
      ),
    )
    if (screenshots) await page.screenshot({ path: `${screenshots}/server-console-320.png`, fullPage: true })
    await page.setViewportSize({ width: 1280, height: 800 })
    await consoleInput.fill('list')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await page.getByText('Delivered to server stdin.', { exact: true }).waitFor()
    assert.deepEqual(consoleInputs, ['list'])
    await page.getByRole('link', { name: 'Networking', exact: true }).click()
    const defaultAddress = page.getByLabel('Saved Java join address')
    await defaultAddress.waitFor()
    assert.equal(await defaultAddress.inputValue(), `survival.${config.domain}`)
    await page.getByRole('link', { name: 'Console', exact: true }).click()
    await page.getByText('Manage Java', { exact: true }).click()
    await page.getByRole('button', { name: 'Install Java', exact: true }).waitFor()
    await page.getByRole('link', { name: 'Files', exact: true }).click()
    await page.getByRole('button', { name: 'data', exact: true }).click()
    const downloaded = page.waitForEvent('download')
    await page.getByRole('link', { name: 'Download hello.txt' }).click()
    assert.equal((await downloaded).suggestedFilename(), 'hello.txt')
    await page.getByRole('button', { name: 'hello.txt', exact: true }).click()
    await page.getByRole('button', { name: 'Open as UTF-8 text' }).click()
    await page.getByLabel('Edit hello.txt', { exact: true }).getByRole('textbox').fill('Edited fixture')
    await page.getByRole('button', { name: 'Save text' }).click()
    await page.getByText('hello.txt saved.').waitFor()
    assert.equal(files.get('data/hello.txt'), 'Edited fixture')
    await page.getByRole('button', { name: 'Upload', exact: true }).click()
    const upload = page.getByRole('dialog', { name: 'Upload', exact: true })
    await upload.getByLabel('File', { exact: true }).setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Fixture upload'),
    })
    page.once('dialog', (dialog) => void dialog.accept())
    await upload.getByRole('button', { name: 'Upload', exact: true }).click()
    await page
      .getByRole('button', { name: 'notes.txt', exact: true })
      .waitFor()
      .catch(async (error) => {
        if (await upload.isVisible()) console.error(await upload.innerText())
        throw error
      })
    assert.equal(files.get('data/notes.txt'), 'Fixture upload')
    await serverNav.getByRole('link', { name: 'Backups', exact: true }).click()
    assert.match(page.url(), /#\/server\/survival\?tab=backups$/)
    await page.getByText('Last successful backup', { exact: true }).waitFor()
    await page.getByText('Next scheduled backup', { exact: true }).waitFor()
    const snapshotRow = page.getByRole('listitem').filter({ hasText: 'abcdef012345' })
    await snapshotRow.waitFor()
    assert.deepEqual(
      await page
        .locator('.backup-timing time')
        .evaluateAll((times) => times.map((time) => time.getAttribute('datetime'))),
      [new Date(now).toISOString(), new Date(state.nextBackups.survival!).toISOString()],
    )
    await snapshotRow.getByRole('button', { name: 'Browse', exact: true }).click()
    await page.getByText('data/world/level.dat', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Close dialog' }).click()
    await snapshotRow.getByRole('button', { name: 'Restore', exact: true }).click()
    const restore = page.getByRole('dialog', { name: 'Restore snapshot' })
    assert.equal(await restore.getByLabel('Restore mode').inputValue(), 'clone')
    assert.equal(await restore.locator('option[value="replace"]').getAttribute('disabled'), '')
    await restore.getByText('abcdef012345', { exact: true }).waitFor()
    await restore.getByLabel('Destination: new server ID').fill('recovery')
    if (screenshots) await page.screenshot({ path: `${screenshots}/restore-review.png` })
    await restore.getByRole('button', { name: 'Restore to new server' }).click()
    await page.getByText('Restored to', { exact: false }).waitFor()
    assert.equal(
      await page.getByRole('link', { name: 'recovery', exact: true }).getAttribute('href'),
      '/#/server/recovery',
    )
    const rawResult = page.locator('.job-result pre')
    assert(!(await rawResult.isVisible()))
    await page.getByText('Raw JSON', { exact: true }).click()
    assert.match(await rawResult.innerText(), /"snapshot": "abcdef012345"/)
    await page.getByRole('link', { name: 'Overview', exact: true }).click()
    await testSoftware(page)
    await testJava(page)
    await testProxy(page)
    await testHosted(page)
    await page.getByRole('link', { name: 'Config', exact: true }).click()
    const editor = page.getByRole('textbox', { name: 'config.yaml editor' })
    await editor.fill('eulaAccepted: true\ndomain: fixture.example.test\n')
    await page.getByRole('button', { name: 'Apply YAML' }).click()
    await page.getByText('config.yaml applied.').waitFor()
    assert(applied && state.config.domain === 'fixture.example.test')
    await page.getByRole('link', { name: 'Access', exact: true }).click()
    await page.getByRole('button', { name: 'Create invitation' }).click()
    const code = await page.getByLabel('Join code', { exact: true }).inputValue()
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await page.getByRole('button', { name: 'New API key' }).click()
    await page.getByLabel('Key name').fill('Automation')
    await page.getByRole('button', { name: 'Create key' }).click()
    assert.equal(await page.getByLabel('New API key', { exact: true }).inputValue(), 'fixture-one-time-token')
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    const apiKeys = page.getByRole('heading', { name: 'API keys' }).locator('xpath=../..')
    await apiKeys.getByRole('button', { name: 'Revoke' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Revoke', exact: true }).click()
    await apiKeys.getByText('No API keys found.').waitFor()
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await page.getByRole('button', { name: 'Have an invitation? Join with a code' }).click()
    await login('invite@example.test', 'fixture-password')
    await page.getByLabel('10-character join code').fill(code)
    await page.getByRole('button', { name: 'Create account' }).click()
    await page.getByRole('heading', { name: 'Access', exact: true }).waitFor()
    assert(invitationUsed)
    assert.deepEqual(errors, [])
    console.log('Isolated browser fixture passed')
  } finally {
    await browser.close()
  }
} finally {
  fixture.stop(true)
}
