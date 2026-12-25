// Smoke-test an installed binary outside the checkout, using a disposable non-Minecraft process.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright-core'
import { client } from '../packages/common/client'
import { configSchema } from '../packages/common'
import { init } from '../packages/runtime'
import { atomicYaml } from '../packages/runtime/config'
import { keyFingerprint, privateKey, publicKey } from '../packages/proxy/transport'
import { version } from '../package.json'

const binary = resolve(process.argv[2] ?? 'dist/ownhost')
const work = mkdtempSync(join(tmpdir(), 'oh-release-'))
const root = join(work, 'installation')
const email = 'admin@example.org',
  password = crypto.randomUUID()
const keyFile = join(work, 'key.pem'),
  certFile = join(work, 'cert.pem')
const env = {
  ...Bun.env,
  OWNHOST_DATA_DIR: root,
  OWNHOST_CONFIG_DIR: join(work, 'profiles'),
  NODE_EXTRA_CA_CERTS: certFile,
  OWNHOST_URL: undefined,
  OWNHOST_TOKEN: undefined,
}
const local = client({ socket: join(root, 'ownhost.sock') })

function tool(...cmd: string[]) {
  const result = Bun.spawnSync(cmd, { cwd: work })
  assert.equal(result.exitCode, 0, result.stderr.toString())
}
async function cli(...args: string[]) {
  const proc = Bun.spawn([binary, '--json', ...args], { cwd: work, env, stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  assert.equal(code, 0, `${args[0]}: ${err} ${out}`)
  return JSON.parse(out)
}
async function daemon(mode: string, ...args: string[]) {
  const proc = Bun.spawn([binary, mode, ...args], { cwd: work, env, stdout: 'ignore', stderr: 'pipe' })
  const reader = proc.stderr.getReader()
  let log = ''
  try {
    while (!log.includes(`Ownhost ${mode} ready`)) {
      const part = await reader.read()
      if (part.done) throw Error(`Could not start ${mode}: ${log}`)
      log += new TextDecoder().decode(part.value)
    }
    const rest = (async () => {
      let errors = ''
      for (;;) {
        const part = await reader.read()
        if (part.done) return errors
        errors += new TextDecoder().decode(part.value)
      }
    })()
    return {
      async [Symbol.asyncDispose]() {
        proc.kill('SIGTERM')
        await proc.exited
        const errors = await rest
        if (mode === 'runtime') assert.equal(proc.exitCode, 0, errors)
      },
    }
  } catch (error) {
    proc.kill()
    await proc.exited
    throw error
  }
}
async function connected() {
  const ready = Promise.withResolvers<void>()
  const stop = local.stream(
    () =>
      void local.overview().then((state) => {
        if (state.host.proxy === 'connected') ready.resolve()
      }, ready.reject),
    ready.reject,
  )
  try {
    await ready.promise
  } finally {
    stop()
  }
}

async function browserFlow(url: string) {
  const executablePath = Bun.env.CHROME ?? Bun.which('chromium')
  assert(executablePath, 'Set CHROME to a Chromium executable')
  const browser = await chromium.launch({ executablePath, args: ['--no-proxy-server'] })
  try {
    const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } })
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const stream = page.waitForEvent('websocket')
    await page.goto(url)
    await page.fill('input[name=email]', email)
    await page.fill('input[name=password]', password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('link', { name: 'Templates', exact: true }).click()
    const ws = await stream
    const live = ws.waitForEvent('framereceived', {
      predicate: ({ payload }) => payload.toString().includes('relayed-console-check'),
    })
    await cli('exec', 'survival', 'say relayed-console-check')
    await live
    await page.getByRole('button', { name: 'New template' }).click()
    await page.fill('input[name=id]', 'blank')
    await page.getByRole('button', { name: 'Create template' }).click()
    await page.getByRole('heading', { name: 'blank', exact: true }).waitFor()
    await page.getByRole('link', { name: 'Overview', exact: true }).click()
    await page.getByRole('link', { name: 'New server' }).click()
    await page.fill('input[name=id]', 'creative')
    await page.getByRole('button', { name: 'Create server' }).click()
    await page.getByRole('heading', { name: 'creative', exact: true }).waitFor()
    await page.getByRole('link', { name: 'Overview', exact: true }).click()
    await page.getByText('creative', { exact: true }).first().waitFor()
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 850 })
      await page.evaluate(() => document.fonts.ready)
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `Overflow at ${width}`,
      )
      if (Bun.env.OWNHOST_SHOTS)
        await page.screenshot({ path: join(Bun.env.OWNHOST_SHOTS, `telemetry-${width}.png`) })
    }
    assert.deepEqual(errors, [])
    const closed = ws.waitForEvent('close')
    const config = (await local.overview()).config
    config.proxy.exposeAdmin = false
    await local.call('config.apply', { config })
    await closed
    await connected()
    assert.equal((await local.overview()).config.proxy.exposeAdmin, false)
    await assert.rejects(page.request.get(url + '/api/overview'))
  } finally {
    await browser.close()
  }
}

async function verify() {
  const sockets = Array.from({ length: 4 }, () =>
    Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } }),
  )
  const [port, sshPort, httpsPort, minecraftPort] = sockets.map((s) => s.port)
  sockets.forEach((socket) => socket.stop(true))
  tool('ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', 'relay')
  tool(
    'openssl',
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-subj',
    '/CN=admin.localhost',
    '-addext',
    'subjectAltName=DNS:admin.localhost,IP:127.0.0.1',
    '-keyout',
    keyFile,
    '-out',
    certFile,
  )
  await init(root, email, password, true)
  const passwordFile = join(work, 'password')
  writeFileSync(passwordFile, password, { mode: 0o600 })
  const config = configSchema.parse({
    eulaAccepted: true,
    domain: 'localhost',
    admin: { tls: true, port },
    tls: { keyFile: '../key.pem', certFile: '../cert.pem' },
    backupDestinations: { local: { type: 'local', path: join(work, 'repo'), passwordFile } },
    backups: { destinations: ['local'] },
  })
  atomicYaml(join(root, 'config.yaml'), config)
  atomicYaml(join(work, 'proxy.yaml'), {
    host: '127.0.0.1',
    hostKeyFile: 'relay',
    authorizedKeyFile: 'home.pub',
    sshPort,
    httpsPort,
    minecraftPort,
  })
  {
    await using home = await daemon('runtime')
    const prepared = await cli('proxy', 'prepare', '--host', '127.0.0.1', '--domain', 'mc.localhost')
    assert(prepared.command.includes(`--public-key '${prepared.publicKey}'`))
    writeFileSync(join(work, 'home.pub'), prepared.publicKey + '\n')
  }
  await using proxy = await daemon('proxy', '--config', 'proxy.yaml')
  const url = `https://admin.localhost:${httpsPort}`
  {
    await using runtime = await daemon('runtime')
    const relayPin = keyFingerprint(privateKey(readFileSync(join(work, 'relay'))).getPublicSSH())
    const homePin = keyFingerprint(publicKey(readFileSync(join(work, 'home.pub'))).getPublicSSH())
    const pairing = `ownhost-proxy-v1 127.0.0.1 mc.localhost ${sshPort} ${minecraftPort} ${httpsPort} ${relayPin} ${homePin}`
    const details = await cli('proxy', 'pair', pairing)
    assert.equal(details.port, sshPort)
    await connected()
    const paired = await local.overview()
    assert.equal(paired.config.proxy.exposeAdmin, false)
    assert.equal(paired.host.proxyVersion, version)
    assert.equal(paired.host.proxyWarning, undefined)
    config.proxy = paired.config.proxy
    console.log('Verified CLI proxy pairing, authenticated reverse tunnel, version and local socket')
    await cli('templates', 'create', 'fixture')
    const template = join(root, 'templates/fixture')
    writeFileSync(
      join(template, 'data/fixture.js'),
      `Bun.listen({hostname:'127.0.0.1',port:Number(process.env.OWNHOST_PORT),socket:{data(){}}});
  for await(const line of console){
    if(line==='stop')process.exit(0)
    console.log(line==='save-all flush'?'Saved the game':line==='save-on'?'Automatic saving is now enabled':line)
  }`,
    )
    mkdirSync(join(template, 'data/world'))
    writeFileSync(join(template, 'data/world/level.dat'), 'fixture bytes')
    const templateConfig = await local.call('templates.get', { id: 'fixture' })
    await local.call('templates.apply', {
      id: 'fixture',
      config: {
        ...templateConfig,
        readiness: 'tcp',
        launch: { mode: 'custom', executable: process.execPath, args: ['fixture.js'] },
      },
    })
    await cli('servers', 'create', 'survival', '--template', 'fixture', '--hostname', 'survival')
    await cli('servers', 'start', 'survival')
    await cli('exec', 'survival', 'say fixture')
    await cli('backups', 'create', 'survival')
    const [snap] = await cli('backups', 'list', 'survival')
    await cli(
      'backups',
      'restore',
      'survival',
      snap.id,
      '--destination',
      'local',
      '--new-id',
      'clone',
      '--template',
      'fixture',
      '--yes',
    )
    assert.equal(readFileSync(join(root, 'servers/clone/data/world/level.dat'), 'utf8'), 'fixture bytes')
    await cli('servers', 'start', 'clone')
    await cli('servers', 'stop', 'clone')
    assert((await local.call('console.logs', { id: 'survival' })).includes('Automatic saving is now enabled'))
    console.log('Verified custom Bun launch, console, live Restic backup, restore and clone launch')
    config.proxy.exposeAdmin = true
    await local.call('config.apply', { config })
    await connected()
    await cli('login', '--url', url, '--email', email, '--password-file', passwordFile)
    const { token } = await cli('tokens', 'create', 'verification')
    const automation = Bun.spawn([binary, '--json', 'servers', 'list'], {
      cwd: work,
      env: { ...env, OWNHOST_URL: url, OWNHOST_TOKEN: token },
      stdout: 'pipe',
      stderr: 'ignore',
    })
    const inventory = await new Response(automation.stdout).json()
    assert.equal(await automation.exited, 0)
    assert(Array.isArray(inventory) && inventory.length === 2)
    assert.equal((await cli('servers', 'list')).length, 2)
    await cli('files', 'upload', 'survival', 'data/roundtrip', join(template, 'data/world/level.dat'))
    await cli('files', 'download', 'survival', 'data/roundtrip', '-o', join(work, 'output'))
    assert.equal(readFileSync(join(work, 'output'), 'utf8'), 'fixture bytes')
    console.log('Verified CLI sign-in and file transfer over relayed TLS')
    await browserFlow(url)
    await cli('--local', 'servers', 'stop', 'survival')
    await cli('--local', 'servers', 'set', 'clone', 'autostart', 'true')
    console.log('Verified real browser, provisioning, narrow viewports and admin revocation')
  }
  await using restarted = await daemon('runtime')
  await connected()
  const state = await local.overview()
  assert.equal(state.config.proxy.exposeAdmin, false)
  const job = state.jobs.find((job) => job.server === 'clone' && job.action === 'servers.start')
  assert(job)
  await cli('--local', 'jobs', 'wait', job.id)
  assert.equal((await local.overview()).servers.find((server) => server.id === 'clone')?.status, 'running')
  await cli('--local', 'servers', 'stop', 'clone')
  console.log('Verified autostart, persisted jobs and private policy after restart')
}
try {
  await verify()
} finally {
  rmSync(work, { recursive: true, force: true })
}
