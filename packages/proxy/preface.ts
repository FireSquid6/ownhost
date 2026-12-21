import type { Duplex } from 'node:stream'

export const minecraftLimit = 2048
export const tlsLimit = 64 * 1024

export function hostname(value: string): string {
  const name = value.toLowerCase().replace(/\.$/, '')
  const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
  if (name.length > 253 || !name.split('.').every(part => label.test(part))) {
    throw new Error('Invalid DNS hostname')
  }
  return name
}

function invalid(): never {
  throw new Error('Invalid protocol preface')
}

export function minecraftName(buffer: Buffer): string | undefined {
  let offset = 0
  function varInt() {
    let result = 0
    for (let index = 0; index < 5; index++) {
      if (offset >= buffer.length) return undefined
      const byte = buffer[offset++]!
      if (index === 4 && byte > 15) invalid()
      result |= (byte & 127) << (7 * index)
      if (byte < 128) return result
    }
    return invalid()
  }
  const length = varInt()
  if (length === undefined) return
  if (length < 6 || length + offset > minecraftLimit) invalid()
  const end = length + offset
  if (buffer.length < end) return
  buffer = buffer.subarray(0, end)
  if (varInt() !== 0 || varInt() === undefined) invalid()
  const size = varInt()
  if (size === undefined || size < 1 || size > 253 + 1 || offset + size + 3 > end) invalid()
  const name = hostname(buffer.toString('latin1', offset, offset + size))
  offset += size + 2 // The address's port is never a routing input.
  const nextState = varInt()
  if (offset !== end || (nextState !== 1 && nextState !== 2)) invalid()
  return name
}

function sni(hello: Buffer): string {
  let offset = 34 // Legacy version and random.
  function take(size: number) {
    if (offset + size > hello.length) invalid()
    const value = hello.subarray(offset, offset + size)
    offset += size
    return value
  }
  const byte = () => take(1)[0]!
  const short = () => take(2).readUInt16BE()
  take(byte()) // Session ID.
  take(short()) // Cipher suites.
  take(byte()) // Compression methods.
  const extensionSize = short()
  if (extensionSize !== hello.length - offset) invalid()
  let name: string | undefined
  while (offset < hello.length) {
    const type = short()
    const value = take(short())
    if (type !== 0) continue
    // Require exactly one host_name entry and no duplicate SNI extension.
    if (name || value.length < 6 || value.readUInt16BE() !== value.length - 2 ||
        value[2] !== 0 || value.readUInt16BE(3) !== value.length - 5) invalid()
    name = hostname(value.toString('latin1', 5))
  }
  return name ?? invalid()
}

export function tlsName(): (buffer: Buffer) => string | undefined {
  const records = Buffer.allocUnsafe(tlsLimit)
  let offset = 0
  let length = 0
  const recordHeader = 5
  const handshakeHeader = 4
  return buffer => {
    while (offset + recordHeader <= buffer.length) {
      if (buffer[offset] !== 22 || buffer[offset + 1] !== 3) invalid()
      const size = buffer.readUInt16BE(offset + 3)
      if (size === 0 || size > 16384) invalid()
      const start = offset + recordHeader
      const end = start + size
      if (end > buffer.length) return
      buffer.copy(records, length, start, end)
      length += size
      offset = end
      if (length < handshakeHeader) continue
      if (records[0] !== 1) invalid()
      const helloEnd = handshakeHeader + records.readUIntBE(1, 3)
      if (helloEnd > tlsLimit) invalid()
      if (helloEnd <= length) return sni(records.subarray(handshakeHeader, helloEnd))
    }
  }
}

export function readPreface(stream: Duplex, limit: number,
    parse: (buffer: Buffer) => string | undefined,
    route: (name: string, first: Buffer, rest: Buffer) => void) {
  const buffer = Buffer.allocUnsafe(limit)
  let length = 0
  const deadline = setTimeout(() => stream.destroy(), 5_000)
  stream.once('close', () => clearTimeout(deadline))
  const ended = () => stream.destroy()
  stream.once('end', ended)
  function read(chunk: Buffer) {
    const size = Math.min(chunk.length, limit - length)
    chunk.copy(buffer, length, 0, size)
    length += size
    const first = buffer.subarray(0, length)
    let name: string | undefined
    try {
      name = parse(first)
    } catch {
      stream.destroy()
      return
    }
    if (!name) {
      if (length === limit) stream.destroy()
      return
    }
    clearTimeout(deadline)
    stream.pause()
    stream.off('data', read)
    stream.off('end', ended)
    route(name, first, chunk.subarray(size))
  }
  stream.on('data', read)
}
