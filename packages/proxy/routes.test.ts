import { expect, test } from 'bun:test'
import { once } from 'node:events'
import { readFile, rename, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createServer as createTlsServer, connect as tlsConnect } from 'node:tls'
import { createServer as createTcpServer, type AddressInfo } from 'node:net'
import { Server, type Connection } from 'ssh2'
import { configSchema, serverSchema, type Instance } from '../common'
import type { NetworkHooks } from '../runtime/contracts'
import { receive, tcp, tempKeys } from './fixtures'
import { connect } from './index'
import { keyFingerprint, lanes, listen, loopback, privateKey, publicKey, relay } from './transport'

const domain = 'mc.test'
const adminName = `admin.${domain}`

function makeCert(root: string, name: string) {
  const result = Bun.spawnSync(['openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
    '-nodes', '-keyout', `${root}/${name}.key`, '-out', `${root}/${name}.crt`, '-days', '2',
    '-subj', `/CN=*.${domain}`, '-addext', `subjectAltName=DNS:*.${domain}`])
  if (result.exitCode !== 0) throw new Error(result.stderr.toString())
}

function packet(host: string, state: number, port = 25565) {
  const hostBytes = Buffer.from(host)
  const payload = Buffer.concat([Buffer.from([0, 47, hostBytes.length]), hostBytes,
    Buffer.from([port >> 8, port & 255, state])])
  return Buffer.concat([Buffer.from([payload.length]), payload])
}

async function tlsRequest(port: number, servername: string, host = servername, path = '/') {
  const socket = tlsConnect({ host: loopback, port, servername, rejectUnauthorized: false })
  const chunks: Buffer[] = []
  let fingerprint: string | undefined
  socket.on('data', (chunk: Buffer) => chunks.push(chunk))
  socket.on('error', () => socket.destroy())
  socket.once('secureConnect', () => {
    fingerprint = socket.getPeerCertificate().fingerprint256
    socket.write(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`)
  })
  await new Promise<void>(resolve => socket.once('close', () => resolve()))
  return { fingerprint, response: Buffer.concat(chunks).toString() }
}

test('game and HTTPS route at home, renew TLS, and close public admin when disabled', async () => {
  const root = await tempKeys()
  const gameA = await tcp(socket => socket.on('data', data => {
    if (data.includes(1)) socket.end('game-A')
  }))
  const gameB = await tcp(socket => socket.on('data', data => {
    if (data.includes(2)) socket.end('game-B')
  }))
  const appA = createServer((_, res) => res.end('public-A'))
  const appB = createServer((_, res) => res.end('public-B'))
  await listen(appA, loopback, 0)
  await listen(appB, loopback, 0)
  const hostKey = await readFile(`${root}/host`)
  const authorized = publicKey(await readFile(`${root}/home.pub`))
  const endpoint = relay(hostKey, authorized)
  await listen(endpoint.server, loopback, 0)
  const game = await tcp(socket => endpoint.forward(lanes.minecraft, socket))
  const web = await tcp(socket => endpoint.forward(lanes.https, socket))
  makeCert(root, 'public')
  makeCert(root, 'admin')
  const admin = createTlsServer({ cert: await readFile(`${root}/admin.crt`), key: await readFile(`${root}/admin.key`) },
    socket => socket.on('data', data => {
      if (data.includes('/held')) socket.write('admin-open')
      else socket.end('HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: 5\r\n\r\nadmin')
    }))
  await listen(admin, loopback, 0)
  const config = configSchema.parse({ eulaAccepted: true, domain,
    admin: { tls: true, port: (admin.address() as AddressInfo).port },
    tls: { certFile: 'public.crt', keyFile: 'public.key' }, proxy: {
      enabled: true, host: loopback, port: (endpoint.server.address() as AddressInfo).port,
      keyFile: 'home', hostKey: keyFingerprint(privateKey(hostKey).getPublicSSH()),
    } })
  const instance = (id: string, gamePort: number, app: typeof appA): Instance => ({ id, status: 'running',
    config: serverSchema.parse({ name: id, minecraft: { hostname: id, port: gamePort },
      http: [{ hostname: id, port: (app.address() as AddressInfo).port }] }) })
  const alpha = instance('alpha', gameA.port, appA)
  const beta = instance('beta', gameB.port, appB)
  const servers = [alpha, beta]
  let ready = Promise.withResolvers<void>()
  const hooks: NetworkHooks = { root, config: () => config, servers: () => servers,
    log() {}, change() {}, event() {}, status(connected) { if (connected) ready.resolve() } }
  let home: Awaited<ReturnType<typeof connect>> | undefined
  let held: ReturnType<typeof tlsConnect> | undefined
  async function recreate() {
    home?.stop()
    ready = Promise.withResolvers<void>()
    home = await connect(hooks)
    await ready.promise
  }
  try {
    await recreate()
    const login = packet(`BeTa.${domain}`, 2)
    expect((await receive(game.port, [login.subarray(0, 2), login.subarray(2, 6), login.subarray(6)])).toString()).toBe('game-B')
    expect((await receive(game.port, [packet(`ALPHA.${domain}.`, 1)])).toString()).toBe('game-A')
    expect((await receive(game.port, [packet(`alpha.${domain}`, 1, config.admin.port)])).toString()).toBe('game-A')
    expect((await receive(game.port, [packet(`absent.${domain}`, 1)])).length).toBe(0)
    expect((await receive(game.port, [Buffer.from([2, 0, 0])])).length).toBe(0)
    beta.status = 'stopped'
    expect((await receive(game.port, [login])).length).toBe(0)
    beta.config.minecraft.hostname = 'alpha'
    expect((await receive(game.port, [packet(`alpha.${domain}`, 1)])).length).toBe(0)
    beta.config.minecraft.hostname = 'beta'
    alpha.config.minecraft.hostname = 'renamed'
    expect((await receive(game.port, [packet(`renamed.${domain}`, 1)])).toString()).toBe('game-A')
    const first = await tlsRequest(web.port, `alpha.${domain}`)
    expect(first.response).toContain('public-A')
    expect((await tlsRequest(web.port, `beta.${domain}`)).response).toContain('public-B')
    expect((await tlsRequest(web.port, `alpha.${domain}`, `beta.${domain}`)).response).toContain('421')
    expect((await tlsRequest(web.port, `alpha.${domain}`, adminName)).response).toContain('421')
    expect((await tlsRequest(web.port, adminName, adminName, '/api/stream')).fingerprint).toBeUndefined()
    expect((await tlsRequest(web.port, `absent.${domain}`)).fingerprint).toBeUndefined()
    alpha.config.http.push({ hostname: 'management', port: config.admin.port })
    alpha.config.http.push({ hostname: 'admin', port: (appA.address() as AddressInfo).port })
    expect((await tlsRequest(web.port, `management.${domain}`)).fingerprint).toBeUndefined()
    beta.config.http.push({ hostname: 'alpha', port: (appB.address() as AddressInfo).port })
    expect((await tlsRequest(web.port, `alpha.${domain}`)).fingerprint).toBeUndefined()
    beta.config.http.pop()
    makeCert(root, 'replacement')
    await rename(`${root}/replacement.key`, `${root}/public.key`)
    await rename(`${root}/replacement.crt`, `${root}/public.crt`)
    const renewed = await tlsRequest(web.port, `alpha.${domain}`)
    expect(renewed.response).toContain('public-A')
    expect(renewed.fingerprint).not.toBe(first.fingerprint)

    config.proxy.exposeAdmin = true
    await recreate()
    const publicAdmin = await tlsRequest(web.port, adminName)
    expect(publicAdmin.response).toContain('admin')
    expect(publicAdmin.fingerprint).toBe((await tlsRequest(config.admin.port, adminName)).fingerprint)
    held = tlsConnect({ host: loopback, port: web.port, servername: adminName, rejectUnauthorized: false })
    await once(held, 'secureConnect')
    held.write(`GET /held HTTP/1.1\r\nHost: ${adminName}\r\n\r\n`)
    expect(String((await once(held, 'data'))[0])).toBe('admin-open')
    const closed = once(held, 'close')
    config.proxy.exposeAdmin = false
    home?.revokeAdmin()
    await closed
    expect((await tlsRequest(web.port, adminName)).fingerprint).toBeUndefined()
    expect((await tlsRequest(config.admin.port, adminName)).response).toContain('admin')
    expect((await tlsRequest(web.port, `alpha.${domain}`)).response).toContain('public-A')
    expect((await receive(game.port, [packet(`renamed.${domain}`, 1)])).toString()).toBe('game-A')
  } finally {
    held?.destroy()
    home?.stop()
    game.stop(); web.stop(); gameA.stop(); gameB.stop()
    admin.close(); appA.close(); appB.close(); endpoint.stop()
    await rm(root, { recursive: true, force: true })
  }
}, 15_000)

test('an untrusted authenticated relay cannot dial a sentinel, activate admin, or reach a Unix socket', async () => {
  const root = await tempKeys()
  const hostKey = await readFile(`${root}/host`)
  let hits = 0
  const sentinel = await tcp(socket => { hits++; socket.destroy() })
  const unixPath = `${root}/admin.sock`
  const unix = createTcpServer(socket => { hits++; socket.destroy() })
  const unixListening = once(unix, 'listening')
  unix.listen(unixPath)
  await unixListening
  const ready = Promise.withResolvers<Connection>()
  const relay = new Server({ hostKeys: [hostKey] }, client => {
    client.on('error', () => client.end())
    client.on('authentication', context => context.accept())
    client.on('request', (accept, refuse, name) => name === 'tcpip-forward' ? accept?.() : refuse?.())
    ready.resolve(client)
  })
  await listen(relay, loopback, 0)
  const config = configSchema.parse({ eulaAccepted: true, admin: { port: sentinel.port }, proxy: {
    enabled: true, host: loopback, port: (relay.address() as AddressInfo).port,
    keyFile: 'home', hostKey: keyFingerprint(privateKey(hostKey).getPublicSSH()),
  } })
  const connected = Promise.withResolvers<void>()
  const home = await connect({ root, config: () => config, servers: () => [],
    log() {}, change() {}, event() {}, status(value) { if (value) connected.resolve() } })
  try {
    const peer = await ready.promise
    await connected.promise
    const refuse = (host: string, port: number) => new Promise(resolve => {
      peer.forwardOut(host, port, loopback, sentinel.port, (error, stream) => {
        stream?.destroy()
        resolve(Boolean(error))
      })
    })
    expect(await refuse(loopback, sentinel.port)).toBe(true)
    expect(await refuse('localhost', lanes.minecraft)).toBe(true)
    expect(await new Promise(resolve => {
      peer.openssh_forwardOutStreamLocal(unixPath, (error, stream) => {
        stream?.destroy()
        resolve(Boolean(error))
      })
    })).toBe(true)
    await new Promise<void>((resolve, reject) => {
      peer.forwardOut(loopback, lanes.minecraft, loopback, sentinel.port, (error, stream) => {
        if (error) return reject(error)
        stream.on('error', reject)
        stream.once('end', resolve)
        stream.resume()
        stream.write(packet('admin.mc.example.com', 1, sentinel.port))
      })
    })
    expect(hits).toBe(0)
  } finally {
    home.stop()
    relay.close()
    sentinel.stop()
    unix.close()
    await rm(root, { recursive: true, force: true })
  }
}, 8_000)