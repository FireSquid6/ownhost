import { expect, test } from 'bun:test'
import { minecraftName, tlsName } from './preface'

function short(value: number) {
  const encoded = Buffer.alloc(2)
  encoded.writeUInt16BE(value)
  return encoded
}

function clientHello(name: string) {
  const host = Buffer.from(name)
  const entry = Buffer.concat([Buffer.from([0]), short(host.length), host])
  const sni = Buffer.concat([short(entry.length), entry])
  const extension = Buffer.concat([short(0), short(sni.length), sni])
  const hello = Buffer.concat([Buffer.from([3, 3]), Buffer.alloc(32), Buffer.from([0]),
    short(2), Buffer.from([0x13, 1, 1, 0]), short(extension.length), extension])
  const header = Buffer.from([1, 0, 0, 0])
  header.writeUIntBE(hello.length, 1, 3)
  return Buffer.concat([header, hello])
}

function record(contents: Buffer) {
  return Buffer.concat([Buffer.from([22, 3, 3]), short(contents.length), contents])
}

test('TLS preface waits for fragmented headers and ClientHello records', () => {
  const hello = clientHello('AlPhA.mc.test.')
  const first = record(hello.subarray(0, 2))
  const fragmented = Buffer.concat([first, record(hello.subarray(2))])
  const parse = tlsName()
  for (let offset = 0; offset < fragmented.length; offset++) {
    expect(parse(fragmented.subarray(0, offset))).toBeUndefined()
  }
  expect(parse(fragmented)).toBe('alpha.mc.test')
  expect(() => tlsName()(record(clientHello('admin.mc.test:8787')))).toThrow()
  expect(() => tlsName()(record(clientHello('admin.mc.test\0other')))).toThrow()
})

test('Java handshakes wait for the complete packet and reject invalid lengths', () => {
  const host = Buffer.from('ALPHA.mc.test.')
  const payload = Buffer.concat([Buffer.from([0, 47, host.length]), host, short(25565), Buffer.from([2])])
  const packet = Buffer.concat([Buffer.from([payload.length]), payload])
  for (let offset = 0; offset < packet.length; offset++) {
    expect(minecraftName(packet.subarray(0, offset))).toBeUndefined()
  }
  expect(minecraftName(packet)).toBe('alpha.mc.test')
  expect(() => minecraftName(Buffer.from([0x80, 0x80, 0x80, 0x80, 0x10]))).toThrow()
})
