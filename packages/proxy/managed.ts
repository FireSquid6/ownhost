import { readFile } from 'node:fs/promises'
import { createServer, type Socket } from 'node:net'
import { Server, type Connection } from 'ssh2'
import { version } from '../../package.json'
import { relayControl, type RelaySnapshot } from './managed-state'
import { minecraftLimit, minecraftName, readPreface } from './preface'
import { bridge, lanes, listen, loopback, privateKey } from './transport'

const handshakeTimeout = 10_000
const minecraftPort = lanes.minecraft

type Peer = {
  ssh: Connection
  socket: Socket
  publicKey: Buffer
  registered: boolean
  streams: Map<Socket, string>
}

function closeStreams(peer: Peer) {
  for (const stream of peer.streams.keys()) stream.destroy()
}

export async function startManagedRelay(options: {
  cloudUrl: string; token: string; statePath: string; hostKey: Buffer
  host?: string; sshPort?: number; minecraftPort?: number
}) {
  privateKey(options.hostKey)
  const lifetime = new AbortController()
  const control = await relayControl(options, lifetime.signal)
  let state = control.initial
  const peers = new Map<string, Peer>()
  const handshakes = new Map<string, { socket: Socket; deadline: ReturnType<typeof setTimeout> }>()
  const players = new Set<Socket>()

  function apply(next: RelaySnapshot) {
    state = next
    for (const [machine, peer] of peers) {
      const key = next.machines.get(machine)
      if (!key || !peer.publicKey.equals(key.getPublicSSH())) {
        peers.delete(machine)
        closeStreams(peer)
        peer.socket.destroy()
        continue
      }
      for (const [socket, name] of peer.streams) {
        if (next.routes.get(name) !== machine) socket.destroy()
      }
    }
  }

  const ssh = new Server({ hostKeys: [options.hostKey], banner: `Ownhost/1 ${version}`,
    keepaliveInterval: 5_000, keepaliveCountMax: 3 }, (client, info) => {
    const transport = handshakes.get(`${info.ip}:${info.port}`)
    if (!transport) return client.end()
    client.on('error', () => transport.socket.destroy())
    let machine: string | undefined
    let peer: Peer | undefined
    client.on('authentication', ctx => {
      const id = ctx.username.toLowerCase()
      const key = state.machines.get(id)
      if (ctx.method !== 'publickey' || !key || peers.has(id)) return ctx.reject(['publickey'])
      const expected = key.getPublicSSH()
      if (ctx.key.algo !== key.type || !expected.equals(ctx.key.data)) return ctx.reject(['publickey'])
      if (!ctx.signature) return ctx.accept()
      if (!ctx.blob || key.verify(ctx.blob, ctx.signature, ctx.hashAlgo) !== true) {
        return ctx.reject(['publickey'])
      }
      machine = id
      peer = {
        ssh: client, socket: transport.socket, publicKey: expected, registered: false, streams: new Map(),
      }
      peers.set(machine, peer)
      ctx.accept()
    })
    client.once('ready', () => clearTimeout(transport.deadline))
    transport.socket.once('close', () => {
      if (!peer || !machine) return
      closeStreams(peer)
      if (peers.get(machine) === peer) peers.delete(machine)
    })
    client.on('request', (accept, reject, name, info) => {
      if (!peer || !machine || peers.get(machine) !== peer || info?.bindAddr !== loopback ||
          info.bindPort !== minecraftPort) return reject?.()
      if (name === 'tcpip-forward' && !peer.registered) peer.registered = true
      else if (name === 'cancel-tcpip-forward' && peer.registered) {
        peer.registered = false
        closeStreams(peer)
      } else return reject?.()
      accept?.()
    })
  })
  const transport = createServer(socket => {
    const id = `${socket.remoteAddress}:${socket.remotePort}`
    const deadline = setTimeout(() => socket.destroy(), handshakeTimeout)
    handshakes.set(id, { socket, deadline })
    socket.on('error', () => socket.destroy())
    socket.once('close', () => {
      clearTimeout(deadline)
      handshakes.delete(id)
    })
    ssh.injectSocket(socket)
  })

  const minecraft = createServer(socket => {
    players.add(socket)
    socket.on('error', () => socket.destroy())
    socket.once('close', () => players.delete(socket))
    readPreface(socket, minecraftLimit, minecraftName, (name, first, rest) => {
      const machine = state.routes.get(name)
      const peer = machine && peers.get(machine)
      if (!peer || !peer.registered) return socket.destroy()
      peer.streams.set(socket, name)
      const deadline = setTimeout(() => socket.destroy(), handshakeTimeout)
      socket.once('close', () => {
        clearTimeout(deadline)
        peer.streams.delete(socket)
      })
      // The reverse channel needs an origin field, not the player's address.
      peer.ssh.forwardOut(loopback, minecraftPort, loopback, 0, (error, channel) => {
        clearTimeout(deadline)
        if (error) return socket.destroy()
        if (socket.destroyed) return channel.destroy()
        control.count(name, first.length + rest.length, 0, 1)
        socket.on('data', (chunk: Buffer) => control.count(name, chunk.length, 0))
        channel.on('data', (chunk: Buffer) => control.count(name, 0, chunk.length))
        channel.write(first)
        if (rest.length) channel.write(rest)
        bridge(socket, channel)
        socket.resume()
      })
    })
  })

  let inFlight: Promise<void> | undefined
  function sync() {
    if (lifetime.signal.aborted) return Promise.resolve()
    return inFlight ??= update().finally(() => { inFlight = undefined })
  }
  async function update() {
    try {
      await control.refresh(apply)
    } catch {
      if (!lifetime.signal.aborted) console.warn('Managed relay could not refresh routing state')
    }
    try {
      await control.submitUsage()
    } catch {
      if (!lifetime.signal.aborted) console.warn('Managed relay will retry its pending usage sample')
    }
  }
  async function stop() {
    lifetime.abort()
    for (const { socket } of handshakes.values()) socket.destroy()
    for (const socket of players) socket.destroy()
    transport.close()
    minecraft.close()
    await inFlight
  }
  try {
    const host = options.host ?? '0.0.0.0'
    await listen(transport, host, options.sshPort ?? 2222)
    await listen(minecraft, host, options.minecraftPort ?? minecraftPort)
  } catch (error) {
    await stop()
    throw error
  }
  return { transport, minecraft, sync, stop }
}

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing ${name}`)
  return value
}

if (import.meta.main) {
  const relay = await startManagedRelay({
    cloudUrl: required('OWNHOST_CLOUD_URL'), token: required('OWNHOST_RELAY_TOKEN'),
    statePath: required('OWNHOST_RELAY_STATE'),
    hostKey: await readFile(required('OWNHOST_RELAY_HOST_KEY')),
  })
  console.info('Managed relay listening (SSH 2222, Minecraft 25565)')
  for (;;) {
    await relay.sync()
    await Bun.sleep(10_000)
  }
}
