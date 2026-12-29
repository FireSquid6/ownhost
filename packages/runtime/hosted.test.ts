import { expect, test } from 'bun:test'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Duplex } from 'node:stream'
import { Server, utils, type Connection } from 'ssh2'
import { tcp } from '../proxy/fixtures'
import { keyFingerprint, lanes, loopback, privateKey, tunnel, type Lane } from '../proxy/transport'
import { hosted } from './hosted'

const linked = {
  status: 'linked', machineId: 'e4f86ca4-d366-454e-a5f1-7df4ae82b987', host: 'relay.ownhost.dev',
  port: 2222, fingerprint: `SHA256:${'a'.repeat(43)}`,
}
const pending = { id: 'pairing', secret: 'private-token', code: 'A1B2C3' }
const world = { serverId: 'survival', hostname: 'world.owner.ownhost.dev', kind: 'paid' } as const
const orphan = { serverId: 'other', hostname: 'orphan.owner.ownhost.dev', kind: 'paid' } as const
const admin = { serverId: 'unsafe', hostname: 'unsafe.owner.ownhost.dev', kind: 'paid' } as const
const cache = { plan: 'paid' as const, routes: [world, orphan, admin] }

function handshake(name: string) {
  const host = Buffer.from(name)
  const prefix = Buffer.from([host.length + 6, 0, 47, host.length])
  return Buffer.concat([prefix, host, Buffer.from([0x63, 0xdd, 2])])
}

function channel() {
  return new Duplex({ read() {}, write(_chunk, _encoding, done) { done() } })
}

test('hosted pairing caches routes, enforces the allowlist and revokes streams', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ownhost-hosted-'))
  const path = join(root, 'hosted.yaml')
  const payload = Buffer.concat([handshake('WORLD.owner.ownhost.dev.'), Buffer.from('remainder')])
  const received = Promise.withResolvers<Buffer>()
  const target = await tcp((socket) => {
    const chunks: Buffer[] = []
    let length = 0
    socket.on('data', (chunk) => {
      chunks.push(chunk)
      length += chunk.length
      if (length >= payload.length) received.resolve(Buffer.concat(chunks))
    })
  })
  let observe: ((lane: Lane, stream: Duplex) => void) | undefined
  let dropped = 0
  let approved = false
  let sync = Response.json(cache)
  const calls: { body: Record<string, string>; bearer: string | null }[] = []
  const options: Parameters<typeof hosted>[0] = {
    root,
    adminPort: 8787,
    runningMinecraft(serverId) {
      if (serverId === world.serverId) return { bind: loopback, port: target.port }
      if (serverId === admin.serverId) return { bind: loopback, port: 8787 }
    },
    change() {},
    dial(config, handle, status) {
      expect(config).toMatchObject({
        host: linked.host, port: linked.port, fingerprint: linked.fingerprint,
        username: linked.machineId, onlyLane: 25565,
      })
      observe = handle
      status(true)
      return () => { dropped++; status(false) }
    },
    async fetch(url, init) {
      expect(url).toBe('https://ownhost.dev/api/runtime')
      expect(init.method).toBe('POST')
      expect(init.redirect).toBe('error')
      const body = JSON.parse(String(init.body))
      calls.push({ body, bearer: new Headers(init.headers).get('authorization') })
      if (body.action === 'start') return Response.json(pending)
      if (body.action === 'claim') return Response.json(approved ? linked : { status: 'waiting' })
      return sync.clone()
    },
  }
  let home = hosted(options)
  try {
    await home.start('Home')
    expect(calls[0]).toEqual({
      body: { action: 'start', name: 'Home', publicKey: expect.stringMatching(/^ssh-ed25519 /) },
      bearer: null,
    })
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(home.status()).toEqual({ status: 'waiting', code: pending.code, warning: undefined })
    await home.refresh()
    expect(calls.at(-1)).toEqual({
      body: { action: 'claim', id: pending.id, secret: pending.secret }, bearer: null,
    })
    expect(observe).toBeUndefined()
    home.stop()
    approved = true
    home = hosted(options)
    await home.refresh()
    expect(calls.at(-1)).toEqual({ body: { action: 'sync' }, bearer: `Bearer ${pending.secret}` })
    expect(home.status()).toEqual({ status: 'linked', ...cache, warning: undefined })
    await home.mutate('publish', 'survival', 'my-world')
    expect(calls.at(-1)?.body).toEqual({ action: 'publish', serverId: 'survival', world: 'my-world' })
    await expect(home.mutate('publish', 'survival', 'bad.label')).rejects.toThrow()
    expect(calls.at(-1)?.body.world).toBe('my-world')

    home.stop()
    sync = Response.json({ error: 'Offline' }, { status: 503 })
    home = hosted(options)
    await home.refresh()
    expect(home.status()).toMatchObject({ status: 'linked', ...cache, warning: 'Hosted service: Offline' })
    expect(home.connected()).toBe(true)
    for (const [lane, name] of [
      [lanes.https, world.hostname], [lanes.minecraft, 'unexpected.ownhost.dev'],
      [lanes.minecraft, orphan.hostname], [lanes.minecraft, admin.hostname],
    ] as const) {
      const rejected = channel()
      const closed = once(rejected, 'close')
      observe!(lane, rejected)
      rejected.push(handshake(name))
      await closed
    }

    const game = channel()
    observe!(lanes.minecraft, game)
    game.push(payload.subarray(0, 2))
    game.push(payload.subarray(2))
    expect(await received.promise).toEqual(payload)

    sync = Response.json({ ...cache, routes: [world, world] })
    await home.refresh()
    expect(home.status()).toMatchObject({ ...cache, warning: 'Invalid hosted service response' })
    expect(game.destroyed).toBe(false)
    sync = Response.json({ ...cache, routes: [orphan] })
    const closed = once(game, 'close')
    await home.mutate('unpublish', world.serverId)
    await closed
    expect(home.status()).toMatchObject({ routes: [orphan] })
    await home.mutate('delete-free', world.serverId)
    expect(calls.at(-1)?.body).toEqual({ action: 'delete-free', serverId: 'survival' })

    sync = Response.json({ error: 'Revoked' }, { status: 401 })
    await home.refresh()
    expect(home.connected()).toBe(false)
    expect(home.status()).toBeUndefined()
    expect(existsSync(path)).toBe(false)
    expect(dropped).toBe(2)
  } finally {
    home.stop()
    target.stop()
    rmSync(root, { recursive: true, force: true })
  }
})

test('hosted SSH pins the host key and registers only the game lane as the machine', async () => {
  const hostKey = utils.generateKeyPairSync('ed25519')
  const key = Buffer.from(utils.generateKeyPairSync('ed25519').private)
  const peers = new Set<Connection>()
  const users = new Set<string>()
  const registrations: { bindAddr: string; bindPort: number }[] = []
  const denied = Promise.withResolvers<void>()
  const relay = new Server({ hostKeys: [hostKey.private] }, (peer) => {
    peers.add(peer)
    peer.on('error', () => peer.end())
    peer.once('close', () => {
      peers.delete(peer)
      denied.resolve()
    })
    peer.on('authentication', (ctx) => {
      users.add(ctx.username)
      if (ctx.method === 'publickey') ctx.accept()
      else ctx.reject(['publickey'])
    })
    peer.on('request', (accept, reject, type, info) => {
      if (type !== 'tcpip-forward' || !info) return reject?.()
      registrations.push(info)
      accept?.()
    })
  })
  relay.listen(0, loopback)
  await once(relay, 'listening')
  const options = {
    host: loopback, port: (relay.address() as AddressInfo).port, key,
    username: linked.machineId, onlyLane: lanes.minecraft,
  }
  const unexpected = () => { throw Error('Unexpected game stream') }
  let stop = tunnel({ ...options, fingerprint: linked.fingerprint }, unexpected, (connected) => {
    expect(connected).toBe(false)
  })
  try {
    await denied.promise
    expect(users.size).toBe(0)
    stop()
    const ready = Promise.withResolvers<void>()
    const fingerprint = keyFingerprint(privateKey(Buffer.from(hostKey.private)).getPublicSSH())
    stop = tunnel({ ...options, fingerprint }, unexpected, (connected) => {
      if (connected) ready.resolve()
    })
    await ready.promise
    expect(users).toEqual(new Set([linked.machineId]))
    expect(registrations).toEqual([{ bindAddr: loopback, bindPort: lanes.minecraft }])
  } finally {
    stop()
    for (const peer of peers) peer.end()
    relay.close()
  }
})

test('expired claim clears pending state; successful unlink clears the approved link', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ownhost-hosted-'))
  let expired = true
  const actions: string[] = []
  const home = hosted({
    root,
    adminPort: 8787,
    runningMinecraft() { return undefined },
    change() {},
    dial(_config, _handle, status) { status(true); return () => status(false) },
    async fetch(_url, init) {
      const { action } = JSON.parse(String(init.body))
      actions.push(action)
      if (action === 'start') return Response.json(pending)
      if (action === 'claim') return expired
        ? Response.json({ error: 'Expired' }, { status: 410 })
        : Response.json(linked)
      return Response.json({ plan: 'free', routes: [] })
    },
  })
  try {
    await home.start('Home')
    await home.refresh()
    expect(home.status()).toBeUndefined()
    expired = false
    await home.start('Home')
    await home.refresh()
    expect(home.connected()).toBe(true)
    await home.unlink()
    expect(actions).toEqual(['start', 'claim', 'start', 'claim', 'sync', 'unlink'])
    expect(home.connected()).toBe(false)
    expect(home.status()).toBeUndefined()
    expect(existsSync(join(root, 'hosted.yaml'))).toBe(false)
  } finally {
    home.stop()
    rmSync(root, { recursive: true, force: true })
  }
})
