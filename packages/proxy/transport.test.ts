import { expect, test } from 'bun:test'
import { readFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { Client } from 'ssh2'
import { receive, relayFixture, tcp, tempKeys } from './fixtures'
import { keyFingerprint, loopback, publicKey, username } from './transport'

const fixturePath = fileURLToPath(new URL('./proof-fixture.ts', import.meta.url))

test('JS-only SSH transports concurrent bytes between separate relay and home processes and reconnects', async () => {
  const root = await tempKeys()
  const echo = await tcp(socket => socket.on('data', data => socket.end(data)))
  const startRelay = (port: number) => relayFixture<{ ssh: number; ingress: number }>(send =>
    Bun.spawn([process.execPath, '--no-addons', fixturePath, 'relay', root, String(port)], {
      ipc: send, stderr: 'inherit',
    }))
  let relay = startRelay(0)
  let home: ReturnType<typeof relayFixture<string>> | undefined
  try {
    const { ssh, ingress } = await relay.next()
    const fingerprint = keyFingerprint(publicKey(await readFile(`${root}/host.pub`)).getPublicSSH())
    async function deny(key: string, pin: string) {
      const privateKey = await readFile(`${root}/${key}`)
      const peer = new Client()
      const outcome = new Promise<string>(resolve => {
        peer.once('ready', () => resolve('accepted'))
        peer.once('error', () => resolve('denied'))
      })
      try {
        peer.connect({ host: loopback, port: ssh, username, privateKey, readyTimeout: 2_000,
          hostVerifier: (key: Buffer) => keyFingerprint(key) === pin })
        expect(await outcome).toBe('denied')
      } finally { peer.destroy() }
    }
    await deny('invalid', fingerprint)
    await deny('home', fingerprint.replace(/.$/, '?'))
    home = relayFixture<string>(send => Bun.spawn([
      process.execPath, '--no-addons', fixturePath, 'home', root, String(ssh), fingerprint,
    ], { ipc: send, stderr: 'inherit', env: { ...process.env, ECHO_PORT: String(echo.port) } }))
    expect(await home.next()).toBe('disconnected')
    expect(await home.next()).toBe('connected')
    const words = ['first', 'second', 'third']
    const results = await Promise.all(words.map(word => receive(ingress, [Buffer.from(word)])))
    expect(results.map(data => data.toString())).toEqual(words)
    await relay.stop()
    expect(await home.next()).toBe('disconnected')
    relay = startRelay(ssh)
    const restarted = await relay.next()
    expect(await home.next()).toBe('connected')
    expect((await receive(restarted.ingress, [Buffer.from('again')])).toString()).toBe('again')
  } finally {
    await home?.stop()
    await relay.stop()
    echo.stop()
    await rm(root, { recursive: true, force: true })
  }
}, 10_000)