import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createConnection, createServer, type AddressInfo, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { listen, loopback } from './transport'

export async function tempKeys() {
  const root = await mkdtemp(`${tmpdir()}/ownhost-proxy-`)
  for (const name of ['host', 'home', 'invalid']) {
    const result = Bun.spawnSync(['ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', `${root}/${name}`])
    if (result.exitCode !== 0) {
      await rm(root, { recursive: true, force: true })
      throw new Error(result.stderr.toString())
    }
  }
  return root
}

export async function tcp(handler: (socket: Socket) => void) {
  const sockets = new Set<Socket>()
  const server = createServer(socket => {
    sockets.add(socket)
    socket.on('error', () => socket.destroy())
    socket.once('close', () => sockets.delete(socket))
    handler(socket)
  })
  await listen(server, loopback, 0)
  return { port: (server.address() as AddressInfo).port,
    stop() { for (const socket of sockets) socket.destroy(); server.close() } }
}

export async function receive(port: number, chunks: Buffer[]) {
  const socket = createConnection(port, loopback)
  const received: Buffer[] = []
  socket.on('data', chunk => received.push(chunk))
  socket.on('error', error => {
    if ((error as NodeJS.ErrnoException).code !== 'ECONNRESET') socket.destroy()
  })
  const closed = new Promise<void>(resolve => socket.once('close', () => resolve()))
  try {
    await once(socket, 'connect')
    for (const chunk of chunks) {
      if (socket.destroyed) break
      await new Promise<void>(resolve => socket.write(chunk, () => resolve()))
    }
    await closed
    return Buffer.concat(received)
  } finally { socket.destroy() }
}

type Child = { kill(): void; exited: Promise<number> }

export function relayFixture<T>(start: (send: (value: T) => void) => Child) {
  const messages: T[] = []
  let receive: ((value: T) => void) | undefined
  const child = start(message => {
    if (receive) {
      const resolve = receive
      receive = undefined
      resolve(message)
    } else messages.push(message)
  })
  return {
    stop: async () => { child.kill(); await child.exited },
    next: () => messages.length ? Promise.resolve(messages.shift()!) : Promise.race([
      new Promise<T>(resolve => { receive = resolve }),
      child.exited.then(code => { throw new Error(`Fixture exited: ${code}`) }),
    ]),
  }
}