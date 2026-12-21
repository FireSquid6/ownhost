import { readFile } from 'node:fs/promises'
import { createConnection, createServer } from 'node:net'
import { dirname, resolve } from 'node:path'
import type { Duplex } from 'node:stream'
import { parse } from 'yaml'
import { z } from 'zod'
import { port } from '../common'
import type { NetworkHooks } from '../runtime/contracts'
import { publicHttps, validPort } from './https'
import { hostname, minecraftLimit, minecraftName, readPreface, tlsLimit, tlsName } from './preface'
import { bridge, lanes, listen, loopback, privateKey, publicKey, relay, relayVersion, tunnel, type Lane } from './transport'

const proxySchema = z.strictObject({
  host: z.string().min(1).default('0.0.0.0'),
  sshPort: port.default(2222), minecraftPort: port.default(25565), httpsPort: port.default(443),
  hostKeyFile: z.string().min(1), authorizedKeyFile: z.string().min(1),
}).refine(config => new Set([config.sshPort, config.minecraftPort, config.httpsPort]).size === 3,
  'Proxy listener ports must be distinct')

export async function runProxy(path: string) {
  const config = proxySchema.parse(parse(await readFile(path, 'utf8')))
  const hostKey = await readFile(resolve(dirname(path), config.hostKeyFile))
  const authorizedKey = await readFile(resolve(dirname(path), config.authorizedKeyFile))
  privateKey(hostKey)
  const endpoint = relay(hostKey, publicKey(authorizedKey))
  function ingress(lane: Lane, service: string) {
    const server = createServer({ pauseOnConnect: true }, socket => {
      console.info(`${service} connection from ${socket.remoteAddress}`)
      endpoint.forward(lane, socket)
    })
    server.maxConnections = 1024
    return server
  }
  const minecraft = ingress(lanes.minecraft, 'Minecraft')
  const https = ingress(lanes.https, 'HTTPS')
  try {
    await listen(minecraft, config.host, config.minecraftPort)
    await listen(https, config.host, config.httpsPort)
    await listen(endpoint.server, config.host, config.sshPort)
    console.info(`Proxy listening on ${config.host} (SSH ${config.sshPort}, Minecraft ${config.minecraftPort}, HTTPS ${config.httpsPort})`)
  } catch (error) {
    minecraft.close()
    https.close()
    endpoint.stop()
    throw error
  }
}

export async function connect(hooks: NetworkHooks): Promise<{ stop(): void; revokeAdmin(): void }> {
  const config = hooks.config()
  if (!config.proxy.enabled) {
    hooks.status(false)
    return { stop() {}, revokeAdmin() {} }
  }
  const { host, port: sshPort, keyFile, hostKey } = config.proxy
  if (!host || !keyFile || !/^SHA256:[A-Za-z0-9+/]{43}$/.test(hostKey)) {
    throw new Error('Proxy requires a host, keyFile and OpenSSH SHA256 hostKey fingerprint')
  }
  const key = await readFile(resolve(hooks.root, keyFile))
  privateKey(key)
  const domain = hostname(config.domain)
  const adminName = `${config.adminLabel}.${domain}`
  const adminStreams = new Set<Duplex>()
  const admitAdmin = config.admin.tls && config.admin.host === loopback &&
    config.tls !== undefined && validPort(config.admin.port)
  if (config.proxy.exposeAdmin && !admitAdmin) {
    throw new Error('Public administration requires TLS and an admin listener on 127.0.0.1')
  }

  function labelFor(name: string) {
    const suffix = `.${domain}`
    if (!name.endsWith(suffix)) return
    const label = name.slice(0, -suffix.length)
    if (label && !label.includes('.')) return label
  }
  function httpPort(name: string) {
    if (name === adminName) return
    const label = labelFor(name)
    if (!label) return
    const routes = hooks.servers().flatMap(server => server.config.http)
    const matches = routes.filter(route => route.hostname === label)
    const match = matches[0]
    if (matches.length !== 1 || !match || match.port === config.admin.port) return
    if (validPort(match.port)) return match.port
  }
  function minecraftPort(name: string) {
    const label = labelFor(name)
    if (!label) return
    const matches = hooks.servers().filter(server => server.config.minecraft.hostname === label)
    const match = matches[0]
    if (matches.length !== 1 || match?.status !== 'running') return
    const { port, bind } = match.config.minecraft
    if (bind === loopback && port !== config.admin.port && validPort(port)) return port
  }
  const https = await publicHttps(hooks, httpPort)

  function forward(stream: Duplex, port: number | undefined, first: Buffer, rest: Buffer) {
    if (stream.destroyed) return
    if (!port) return stream.destroy()
    const target = createConnection(port, loopback)
    target.write(first)
    if (rest.length) target.write(rest)
    bridge(stream, target)
    stream.resume()
  }
  function incoming(lane: Lane, stream: Duplex) {
    if (lane === lanes.minecraft) {
      return readPreface(stream, minecraftLimit, minecraftName, (name, first, rest) => {
        forward(stream, minecraftPort(name), first, rest)
      })
    }
    readPreface(stream, tlsLimit, tlsName(), (name, first, rest) => {
      if (name === adminName) {
        if (!admitAdmin || !hooks.config().proxy.exposeAdmin) return stream.destroy()
        adminStreams.add(stream)
        stream.once('close', () => adminStreams.delete(stream))
        return forward(stream, config.admin.port, first, rest)
      }
      if (!https || !httpPort(name)) return stream.destroy()
      let closed = false
      stream.once('close', () => { closed = true })
      void https.port().then(port => {
        if (!closed) forward(stream, port, first, rest)
      }, () => stream.destroy())
    })
  }
  let announcedConnection = false
  const stopTunnel = tunnel({ host, port: sshPort, key, fingerprint: hostKey }, incoming, (connected, banner) => {
    const reported = connected ? relayVersion(banner ?? '') : undefined
    hooks.status(connected, reported?.version, reported?.warning)
    hooks.change()
    if (connected) hooks.event('info', 'Proxy connected')
    else if (announcedConnection) hooks.event('warn', 'Proxy disconnected')
    announcedConnection = connected
  })
  return {
    stop() { stopTunnel(); https?.stop() },
    revokeAdmin() { for (const stream of adminStreams) stream.destroy() },
  }
}