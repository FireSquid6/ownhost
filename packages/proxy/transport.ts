import { createHash, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type Server as Listener, type Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import { Client, Server, utils, type Connection } from 'ssh2'
import { version } from '../../package.json'

export const loopback = '127.0.0.1'
export const username = 'ownhost'
export const lanes = { minecraft: 25565, https: 443 } as const
export type Lane = (typeof lanes)[keyof typeof lanes]
const lanePorts = Object.values(lanes)
const handshakeTimeout = 10_000

export function keyFingerprint(key: Buffer): string {
  return 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=$/, '')
}

export function publicKey(contents: Buffer) {
  const key = utils.parseKey(contents)
  if (key instanceof Error || Array.isArray(key) || key.isPrivateKey()) {
    throw new Error('Expected one OpenSSH public key')
  }
  return key
}

export function privateKey(contents: Buffer) {
  const key = utils.parseKey(contents)
  if (key instanceof Error || Array.isArray(key) || !key.isPrivateKey()) {
    throw new Error('Expected one unencrypted SSH private key')
  }
  return key
}

export async function listen(server: Listener, host: string, port: number) {
  const ready = once(server, 'listening')
  server.listen(port, host)
  await ready
}

export function bridge(left: Duplex, right: Duplex) {
  left.on('error', () => right.destroy())
  right.on('error', () => left.destroy())
  left.once('close', () => right.destroy())
  right.once('close', () => left.destroy())
  left.pipe(right).pipe(left)
}

export function relay(hostKey: Buffer, authorized: ReturnType<typeof publicKey>) {
  const sockets = new Map<string, { socket: Socket; deadline: ReturnType<typeof setTimeout> }>()
  const registered = new Set<Lane>()
  const expected = authorized.getPublicSSH()
  let active: Connection | undefined
  const ssh = new Server({ hostKeys: [hostKey], banner: `Ownhost/1 ${version}` }, (client, info) => {
    const pending = sockets.get(`${info.ip}:${info.port}`)
    client.on('error', () => pending?.socket.destroy())
    client.once('close', () => {
      if (active !== client) return
      registered.clear()
      active = undefined
    })
    client.on('authentication', (ctx) => {
      if (active || ctx.username !== username || ctx.method !== 'publickey') {
        return ctx.reject(['publickey'])
      }
      const key = ctx.key.data
      if (ctx.key.algo !== authorized.type || key.length !== expected.length ||
          !timingSafeEqual(key, expected)) return ctx.reject(['publickey'])
      if (!ctx.signature) return ctx.accept()
      if (!ctx.blob || authorized.verify(ctx.blob, ctx.signature, ctx.hashAlgo) !== true) {
        return ctx.reject(['publickey'])
      }
      active = client
      ctx.accept()
    })
    client.once('ready', () => clearTimeout(pending?.deadline))
    client.on('request', (accept, reject, name, info) => {
      const lane = lanePorts.find(port => port === info?.bindPort)
      if (active !== client || info?.bindAddr !== loopback || lane === undefined) return reject?.()
      if (name === 'tcpip-forward') registered.add(lane)
      else if (name === 'cancel-tcpip-forward') registered.delete(lane)
      else return reject?.()
      accept?.()
    })
  })
  const server = createServer(socket => {
    const id = `${socket.remoteAddress}:${socket.remotePort}`
    const deadline = setTimeout(() => socket.destroy(), handshakeTimeout)
    sockets.set(id, { socket, deadline })
    socket.once('close', () => {
      clearTimeout(deadline)
      sockets.delete(id)
    })
    ssh.injectSocket(socket)
  })
  server.maxConnections = 32
  return {
    server,
    forward(lane: Lane, socket: Socket) {
      socket.on('error', () => socket.destroy())
      if (!active || !registered.has(lane) || !socket.remoteAddress) return socket.destroy()
      socket.setTimeout(handshakeTimeout, () => socket.destroy())
      active.forwardOut(loopback, lane, socket.remoteAddress, socket.remotePort ?? 0, (error, channel) => {
        if (error) return socket.destroy()
        if (socket.destroyed) return channel.destroy()
        socket.setTimeout(0)
        bridge(socket, channel)
      })
    },
    stop() {
      for (const { socket } of sockets.values()) socket.destroy()
      server.close()
    },
  }
}

export function relayVersion(banner: string) {
  // Banners are untrusted display hints, never an authorization or routing input.
  const match = /^Ownhost\/(\d+) (\d{1,8}\.\d{1,8}\.\d{1,8}(?:-[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?)$/.exec(banner)
  if (!match) {
    return { warning: 'Proxy version unknown. Update the VPS to enable version checks.' }
  }
  const remote = match[2]
  if (match[1] !== '1') return { version: remote, warning: 'Incompatible proxy protocol. Use matching Ownhost versions.' }
  if (Bun.semver.order(remote, version) < 0) return { version: remote, warning: `Proxy ${remote} is older than home ${version}. Update the VPS.` }
  return { version: remote }
}

export function tunnel(options: {
  host: string; port: number; key: Buffer; fingerprint: string; username?: string; onlyLane?: Lane
}, handle: (lane: Lane, stream: Duplex) => void, status: (connected: boolean, banner?: string) => void) {
  const requested = options.onlyLane === undefined ? lanePorts : [options.onlyLane]
  let client: Client | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let connected = false
  const streams = new Set<Duplex>()
  const setStatus = (next: boolean, banner?: string) => {
    if (next === connected) return
    connected = next
    status(next, banner)
  }
  const dropStreams = () => {
    for (const stream of streams) stream.destroy()
    streams.clear()
  }
  function dial() {
    const peer = new Client()
    let banner = ''
    peer.once('banner', message => { if (message.length <= 100) banner = message.trim() })
    client = peer
    peer.on('error', () => peer.destroy())
    peer.once('close', () => {
      client = undefined
      dropStreams()
      setStatus(false)
      if (!stopped) retry = setTimeout(dial, 1_000)
    })
    peer.on('tcp connection', (info, accept, reject) => {
      const lane = requested.find(port => port === info.destPort)
      if (stopped || !connected || info.destIP !== loopback || lane === undefined || streams.size >= 1024) {
        return reject()
      }
      const stream = accept()
      streams.add(stream)
      stream.on('error', () => stream.destroy())
      stream.once('close', () => streams.delete(stream))
      handle(lane, stream)
    })
    peer.once('ready', async () => {
      try {
        await Promise.all(requested.map(lane => new Promise<void>((resolve, reject) => {
          peer.forwardIn(loopback, lane, error => error ? reject(error) : resolve())
        })))
        if (!stopped && client === peer) setStatus(true, banner)
      } catch {
        peer.destroy()
      }
    })
    peer.connect({ host: options.host, port: options.port, username: options.username ?? username, privateKey: options.key,
      hostVerifier: (key: Buffer) => keyFingerprint(key) === options.fingerprint,
      readyTimeout: handshakeTimeout, keepaliveInterval: 5_000, keepaliveCountMax: 3 })
  }
  status(false)
  dial()
  return () => {
    stopped = true
    clearTimeout(retry)
    dropStreams()
    client?.destroy()
    setStatus(false)
  }
}
