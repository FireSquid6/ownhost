import { createServer, createConnection } from 'node:net'
import type { ServerConfig } from '../common'

export type Players = { players?: number; maxPlayers?: number }
const maxStatusBytes = 128 * 1024

function varInt(value: number): Buffer {
  const bytes: number[] = []
  while (value > 127) {
    bytes.push((value & 127) | 128)
    value >>>= 7
  }
  return Buffer.from([...bytes, value])
}

function readVarInt(bytes: Buffer, offset: number): [number, number] | undefined {
  let value = 0
  for (let shift = 0; shift < 35; shift += 7) {
    const byte = bytes[offset++]
    if (byte === undefined) return
    value += (byte & 127) * 2 ** shift
    if (byte < 128) return [value, offset]
  }
  throw new Error('Invalid Minecraft status VarInt')
}

function statusRequest(host: string, port: number): Buffer {
  const address = Buffer.from(host)
  const addressPort = Buffer.alloc(2)
  addressPort.writeUInt16BE(port)
  // Protocol 47 is a status-only hint; Java servers return their actual version in the response.
  const handshake = Buffer.concat([
    Buffer.from([0, 47]), varInt(address.length), address, addressPort, Buffer.from([1]),
  ])
  return Buffer.concat([varInt(handshake.length), handshake, Buffer.from([1, 0])])
}

function statusResponse(bytes: Buffer): Players | undefined {
  const frame = readVarInt(bytes, 0)
  if (!frame) return
  const [size, start] = frame
  if (size > maxStatusBytes || size < 3) throw new Error('Invalid Minecraft status packet size')
  if (bytes.length < start + size) return
  const packet = bytes.subarray(start, start + size)
  const id = readVarInt(packet, 0)
  if (!id || id[0] !== 0) throw new Error('Invalid Minecraft status packet ID')
  const length = readVarInt(packet, id[1])
  if (!length || length[0] !== packet.length - length[1]) throw new Error('Invalid Minecraft status string')
  const status = JSON.parse(packet.toString('utf8', length[1]))
  if (!status || typeof status.version?.name !== 'string' || !Number.isInteger(status.version.protocol)) {
    throw new Error('Invalid Minecraft status response')
  }
  const count = (value: unknown) => {
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
  }
  return { players: count(status.players?.online), maxPlayers: count(status.players?.max) }
}

export function probe(config: ServerConfig, signal: AbortSignal): Promise<Players> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    const { bind: host, port } = config.minecraft
    const socket = createConnection({ host, port })
    const abort = () => finish(signal.reason)
    const timeout = setTimeout(() => finish(new Error('Minecraft status probe timed out')), 1000)
    function finish(error: unknown, result?: Players) {
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      socket.destroy()
      if (result) resolve(result)
      else reject(error)
    }
    let bytes: Buffer | undefined
    let received = 0
    socket.on('error', finish)
    socket.on('close', () => finish(new Error('Minecraft closed the status connection')))
    socket.once('connect', () => {
      if (config.readiness === 'tcp') finish(null, {})
      else socket.write(statusRequest(host, port))
    })
    socket.on('data', chunk => {
      try {
        bytes ??= Buffer.allocUnsafe(maxStatusBytes + 5)
        if (received + chunk.length > bytes.length) throw new Error('Minecraft status response is too large')
        received += chunk.copy(bytes, received)
        const result = statusResponse(bytes.subarray(0, received))
        if (result) finish(null, result)
      } catch (error) {
        finish(error)
      }
    })
    signal.addEventListener('abort', abort, { once: true })
  })
}

export async function assertPortFree({ bind: host, port }: ServerConfig['minecraft']) {
  const socket = createServer()
  await new Promise<void>((resolve, reject) => {
    socket.once('error', reject)
    socket.listen({ host, port, exclusive: true }, resolve)
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'EADDRINUSE') throw new Error(`Minecraft port ${host}:${port} is already in use`)
    throw new Error(`Cannot bind Minecraft port ${host}:${port}: ${error.code ?? 'unknown error'}`)
  })
  await new Promise<void>((resolve, reject) => socket.close(error => error ? reject(error) : resolve()))
}
