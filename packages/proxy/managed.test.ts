import { expect, test } from 'bun:test'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { connect, type AddressInfo, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client, utils } from 'ssh2'
import { receive } from './fixtures'
import { parseSnapshot } from './managed-state'
import { startManagedRelay } from './managed'
import { keyFingerprint, lanes, loopback, privateKey } from './transport'

const machineA = crypto.randomUUID()
const machineB = crypto.randomUUID()
const keyA = utils.generateKeyPairSync('ed25519')
const keyB = utils.generateKeyPairSync('ed25519')
const alphaRoute = { hostname: 'alpha.mc.test', machineId: machineA }
const betaRoute = { hostname: 'beta.mc.test', machineId: machineB }
const snapshot = {
  machines: [{ id: machineA, publicKey: keyA.public }, { id: machineB, publicKey: keyB.public }],
  routes: [alphaRoute, betaRoute],
}

function handshake(name: string, state: number) {
  const address = Buffer.from(name)
  const body = Buffer.concat([
    Buffer.from([0, 47, address.length]), address, Buffer.from([0x63, 0xdd, state]),
  ])
  return Buffer.concat([Buffer.from([body.length]), body])
}

function readBytes(socket: Socket, size: number) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    let remaining = size
    const closed = () => reject(new Error('Player connection closed before reply'))
    socket.once('close', closed)
    function receiveChunk(chunk: Buffer) {
      chunks.push(chunk)
      remaining -= chunk.length
      if (remaining > 0) return
      socket.off('data', receiveChunk)
      socket.off('close', closed)
      resolve(Buffer.concat(chunks))
    }
    socket.on('data', receiveChunk)
  })
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'ownhost-managed-'))
  const hostKey = Buffer.from(utils.generateKeyPairSync('ed25519').private)
  const statePath = join(root, 'state.json')
  const requests: string[] = []
  const api = { snapshot, getStatus: 200, postStatus: 200 }
  const http = Bun.serve({ hostname: loopback, port: 0, async fetch(request) {
    const path = new URL(request.url).pathname
    if (request.headers.get('Authorization') !== 'Bearer test-relay' || path !== '/api/relay') {
      return new Response(null, { status: 401 })
    }
    if (request.method === 'GET') return Response.json(api.snapshot, { status: api.getStatus })
    if (request.method !== 'POST' || request.headers.get('Content-Type') !== 'application/json') {
      return new Response(null, { status: 400 })
    }
    requests.push(await request.text())
    return new Response(null, { status: api.postStatus })
  } })
  const open = () => startManagedRelay({ cloudUrl: http.url.href, token: 'test-relay',
    hostKey, statePath, host: loopback, sshPort: 0, minecraftPort: 0 })
  const cleanup = async () => { await http.stop(true); await rm(root, { recursive: true, force: true }) }
  const fingerprint = keyFingerprint(privateKey(hostKey).getPublicSSH())
  return { open, cleanup, fingerprint, api, requests, statePath }
}

type Relay = Awaited<ReturnType<typeof startManagedRelay>>
const addressPort = (server: Relay['transport']) => (server.address() as AddressInfo).port

function home(relay: Relay, fingerprint: string, username: string, key: string, marker: string) {
  const client = new Client()
  client.on('error', () => client.destroy())
  client.on('tcp connection', (info, accept) => {
    const channel = accept()
    if (info.srcIP !== loopback || info.srcPort !== 0 ||
        info.destIP !== loopback || info.destPort !== lanes.minecraft) {
      return channel.destroy()
    }
    channel.write(marker)
    channel.pipe(channel)
  })
  const ready = once(client, 'ready')
  client.connect({ username, privateKey: key, host: loopback, port: addressPort(relay.transport),
    hostVerifier: (key: Buffer) => keyFingerprint(key) === fingerprint })
  return { client, ready }
}

function register(client: Client, address = loopback, port: number = lanes.minecraft) {
  return new Promise<void>((resolve, reject) => {
    client.forwardIn(address, port, error => error ? reject(error) : resolve())
  })
}

async function registeredHome(...args: Parameters<typeof home>) {
  const { client, ready } = home(...args)
  await ready
  await register(client)
  return client
}

async function player(relay: Relay, bytes: Buffer, marker: string) {
  const socket = connect(addressPort(relay.minecraft), loopback)
  socket.on('error', () => socket.destroy())
  try {
    await once(socket, 'connect')
    const reply = readBytes(socket, marker.length + bytes.length)
    socket.write(bytes.subarray(0, 3))
    socket.write(bytes.subarray(3))
    expect(await reply).toEqual(Buffer.concat([Buffer.from(marker), bytes]))
    return socket
  } catch (error) {
    socket.destroy()
    throw error
  }
}

async function exchange(socket: Socket, text: string) {
  const bytes = Buffer.from(text)
  const reply = readBytes(socket, bytes.length)
  socket.write(bytes)
  expect(await reply).toEqual(bytes)
}

test('rejects invalid keys, UUIDs, duplicate routes and routes to unlisted machines', () => {
  expect(parseSnapshot(snapshot).routes.size).toBe(2)
  for (const invalid of [
    { ...snapshot, machines: [{ id: 'admin', publicKey: keyA.public }] },
    { ...snapshot, machines: [{ id: machineA, publicKey: keyA.private }] },
    { ...snapshot, machines: [
      snapshot.machines[0], { id: machineA.toUpperCase(), publicKey: keyB.public },
    ] },
    { ...snapshot, routes: [{ hostname: 'bad host', machineId: machineA }] },
    { ...snapshot, routes: [{ hostname: 'alpha.mc.test', machineId: crypto.randomUUID() }] },
    { ...snapshot, routes: [...snapshot.routes, { hostname: 'ALPHA.mc.test.', machineId: machineB }] },
  ]) expect(() => parseSnapshot(invalid)).toThrow()
})

test('only authenticated machines can open the game lane; handshake and payload replay exactly', async () => {
  const fixtureState = await fixture()
  const { fingerprint, api } = fixtureState
  const relay = await fixtureState.open()
  try {
    await relay.sync()
    const wrong = home(relay, fingerprint, machineA, keyB.private, 'X')
    await expect(wrong.ready).rejects.toThrow()
    const alpha = home(relay, fingerprint, machineA, keyA.private, 'A')
    const beta = home(relay, fingerprint, machineB, keyB.private, 'B')
    await Promise.all([alpha.ready, beta.ready])
    await expect(register(alpha.client, loopback, lanes.https)).rejects.toThrow()
    await expect(register(alpha.client, '0.0.0.0')).rejects.toThrow()
    await expect(new Promise<void>((resolve, reject) => {
      alpha.client.shell(error => error ? reject(error) : resolve())
    })).rejects.toThrow()
    await expect(new Promise<void>((resolve, reject) => {
      alpha.client.forwardOut(loopback, 0, loopback, lanes.minecraft, error => {
        if (error) reject(error)
        else resolve()
      })
    })).rejects.toThrow()
    const gamePort = addressPort(relay.minecraft)
    const login = Buffer.concat([handshake('ALPHA.mc.test.', 2), Buffer.alloc(4096, 0xab)])
    expect(await receive(gamePort, [login])).toHaveLength(0)
    await Promise.all([register(alpha.client), register(beta.client)])
    const first = await player(relay, login, 'A')
    const second = await player(relay, handshake('beta.mc.test', 1), 'B')
    expect(await receive(gamePort, [handshake('unknown.mc.test', 1)])).toHaveLength(0)
    expect(await receive(gamePort, [Buffer.from([2, 0, 0])])).toHaveLength(0)

    api.snapshot = { ...snapshot, routes: [...snapshot.routes, alphaRoute] }
    await relay.sync()
    await exchange(first, 'still live after invalid snapshot')
    expect(JSON.parse(await readFile(fixtureState.statePath, 'utf8'))).toEqual(snapshot)

    const firstClosed = once(first, 'close')
    api.snapshot = { ...snapshot, routes: [{ ...alphaRoute, machineId: machineB }, betaRoute] }
    await relay.sync()
    await firstClosed
    const reassigned = await player(relay, handshake('alpha.mc.test', 2), 'B')
    await exchange(second, 'other route is not affected')
    const rotated = once(beta.client, 'close')
    const secondClosed = once(second, 'close')
    const reassignedClosed = once(reassigned, 'close')
    const replacement = utils.generateKeyPairSync('ed25519')
    api.snapshot = { ...api.snapshot, machines: [
      snapshot.machines[0]!, { id: machineB, publicKey: replacement.public },
    ] }
    await relay.sync()
    await Promise.all([rotated, secondClosed, reassignedClosed])
    const oldKey = home(relay, fingerprint, machineB, keyB.private, 'X')
    await expect(oldKey.ready).rejects.toThrow()
    const replacementClient = await registeredHome(relay, fingerprint, machineB, replacement.private, 'B')
    const held = await player(relay, handshake('beta.mc.test', 1), 'B')
    const heldClosed = once(held, 'close')
    await new Promise<void>((resolve, reject) => {
      replacementClient.unforwardIn(loopback, lanes.minecraft, error => error ? reject(error) : resolve())
    })
    await heldClosed
    await register(replacementClient)
    const removedPlayer = await player(relay, handshake('beta.mc.test', 1), 'B')
    const removed = Promise.all([once(replacementClient, 'close'), once(removedPlayer, 'close')])
    api.snapshot = { machines: [snapshot.machines[0]!], routes: [] }
    await relay.sync()
    await removed
  } finally {
    await relay.stop()
    await fixtureState.cleanup()
  }
})

test('restart uses cached routes during outage and retries exactly the same usage sample', async () => {
  const fixtureState = await fixture()
  const { api, fingerprint, requests, statePath } = fixtureState
  let relay = await fixtureState.open()
  try {
    await relay.sync()
    expect(JSON.parse(await readFile(statePath, 'utf8'))).toEqual(snapshot)
    await registeredHome(relay, fingerprint, machineA, keyA.private, 'A')
    const bytes = handshake('alpha.mc.test', 2)
    const stream = await player(relay, bytes, 'A')
    await exchange(stream, 'extra')
    api.getStatus = 503
    api.postStatus = 503
    await relay.sync()
    await relay.sync()
    expect(requests).toHaveLength(2)
    expect(requests[0]).toBe(requests[1])
    expect(JSON.parse(requests[0]!)).toEqual({ sampleId: expect.any(String), usage: [
      { hostname: alphaRoute.hostname, receivedBytes: bytes.length + 5,
        sentBytes: bytes.length + 6, connections: 1 },
    ] })
    await relay.stop()
    relay = await fixtureState.open()
    await registeredHome(relay, fingerprint, machineA, keyA.private, 'A')
    await player(relay, bytes, 'A')
    api.postStatus = 200
    await relay.sync()
    expect(requests[2]).toBe(requests[0])
    await relay.sync()
    expect(requests).toHaveLength(4)
    expect(JSON.parse(requests[3]!).sampleId).not.toBe(JSON.parse(requests[0]!).sampleId)
    await expect(readFile(`${statePath}.usage`)).rejects.toMatchObject({ code: 'ENOENT' })
  } finally {
    await relay.stop()
    await fixtureState.cleanup()
  }
})
