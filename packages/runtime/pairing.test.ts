import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configSchema } from '../common'
import { keyFingerprint, publicKey, relayVersion } from '../proxy/transport'
import { pairProxy, prepareProxy } from './pairing'

const target = { host: '192.0.2.2', domain: 'mc.example.org' }
const relayPin = 'SHA256:' + 'A'.repeat(43)
let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ownhost-pair-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

test('prepare returns only a reusable public key and a literal installation command', () => {
  const result = prepareProxy(root, target)
  expect(result.publicKey).toMatch(/^ssh-ed25519 [a-zA-Z0-9+/=]+$/)
  expect(result.command).toBe(
    `curl -fsSL https://firesquid6.github.io/ownhost/install-proxy.sh | sudo sh -s -- --host '192.0.2.2' --domain 'mc.example.org' --public-key '${result.publicKey}'`,
  )
  expect(prepareProxy(root, target)).toEqual(result)
  const pin = keyFingerprint(publicKey(Buffer.from(result.publicKey)).getPublicSSH())
  const line = `ownhost-proxy-v1 ${target.host} ${target.domain} 2222 25575 443 ${relayPin} ${pin}`
  const { proxy, details } = pairProxy(root, line)
  expect(statSync(join(root, proxy.keyFile)).mode & 0o777).toBe(0o600)
  expect(details).toEqual({ ...target, port: 2222, minecraftPort: 25575, httpsPort: 443 })
  const saved = configSchema.parse({ eulaAccepted: true, proxy }).proxy
  expect(saved).toMatchObject({
    enabled: true,
    exposeAdmin: false,
    hostKey: relayPin,
    minecraftPort: 25575,
  })
  for (const bad of [
    line.replace('2222', '443'),
    line.replace('25575', '65536'),
    line.replace(pin, relayPin),
    line.replace(relayPin, 'bad'),
    line + ' extra',
  ]) {
    expect(() => pairProxy(root, bad)).toThrow()
  }
})

test('proxy configs without a public Minecraft port use the standard port', () => {
  const legacy = configSchema.parse({ eulaAccepted: true, proxy: { port: 2222 } })
  expect(legacy.proxy.minecraftPort).toBe(25565)
})

test('bad host, domain and missing or linked keys fail before command generation', () => {
  for (const invalid of ["x'; echo hi; '", 'x\n.example.com', '$(id).example.org', '--foo', '9.876.0.1']) {
    expect(() => prepareProxy(root, { ...target, host: invalid })).toThrow()
    expect(() => prepareProxy(root, { ...target, domain: invalid })).toThrow()
  }
  expect(() =>
    pairProxy(root, `ownhost-proxy-v1 vps.example.org mc.example.org 2222 25565 443 ${relayPin} ${relayPin}`),
  ).toThrow('Prepare')
  expect(readdirSync(root)).toEqual([])
  symlinkSync('other', join(root, 'proxy-client.ed25519'))
  expect(() => prepareProxy(root, target)).toThrow('regular file')
})

test('version diagnostics do not reflect untrusted banner text', () => {
  expect(relayVersion('Ownhost/1 0.0.1').warning).toContain('older')
  expect(relayVersion('Ownhost/2 1.0.0').warning).toContain('Incompatible')
  for (const banner of ['', '\x1b[2J', 'Ownhost/1 123456789012345678901234.0.0', 'Ownhost/1 0.1.0-.']) {
    expect(relayVersion(banner).warning).toContain('unknown')
    expect(relayVersion(banner).version).toBeUndefined()
  }
})
