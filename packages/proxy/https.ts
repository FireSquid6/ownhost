import { readFile } from 'node:fs/promises'
import { request, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer, type Server } from 'node:https'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { createSecureContext, type TLSSocket } from 'node:tls'
import type { NetworkHooks } from '../runtime/contracts'
import { hostname } from './preface'
import { listen, loopback } from './transport'

function headers(input: IncomingHttpHeaders) {
  const hop = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
    'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'forwarded', 'x-real-ip'])
  for (const field of input.connection?.split(',') ?? []) hop.add(field.trim().toLowerCase())
  const forwarded = Object.entries(input).filter(([key]) => !hop.has(key) && !key.startsWith('x-forwarded-'))
  return Object.fromEntries(forwarded)
}

function matchingHost(req: IncomingMessage) {
  const hosts: string[] = []
  for (let index = 0; index < req.rawHeaders.length; index += 2) {
    if (req.rawHeaders[index]?.toLowerCase() === 'host') hosts.push(req.rawHeaders[index + 1]!)
  }
  if (hosts?.length !== 1) return
  const hostPort = /^(?<host>[a-z0-9.-]+)(?::(?<port>[0-9]{1,5}))?$/i
  const authority = hostPort.exec(hosts[0]!)?.groups
  const sni = (req.socket as TLSSocket & { servername?: string }).servername
  if (!authority?.host || !sni || (authority.port && !validPort(Number(authority.port)))) return
  try {
    const name = hostname(authority.host)
    if (hostname(sni) === name) return name
  } catch {
    return undefined
  }
}

export function validPort(port: number) {
  return Number.isInteger(port) && port > 0 && port <= 65535
}

type Route = (name: string) => number | undefined

function proxyRequest(req: IncomingMessage, res: ServerResponse, target: Route) {
  const name = matchingHost(req)
  const port = name && target(name)
  if (!port) {
    res.writeHead(421, { connection: 'close' }).end()
    return
  }
  if (!req.url?.startsWith('/') || req.url.startsWith('//')) {
    res.writeHead(400, { connection: 'close' }).end()
    return
  }
  const upstream = request({ hostname: loopback, port, method: req.method,
    path: req.url, headers: headers(req.headers), agent: false, timeout: 30_000 }, response => {
    res.writeHead(response.statusCode ?? 502, headers(response.headers))
    response.on('error', () => res.destroy())
    response.pipe(res)
  })
  upstream.on('timeout', () => upstream.destroy(new Error('HTTP upstream timed out')))
  upstream.on('error', () => {
    if (res.headersSent) res.destroy()
    else res.writeHead(502, { connection: 'close' }).end()
  })
  res.once('close', () => upstream.destroy())
  req.once('error', () => upstream.destroy())
  req.pipe(upstream)
}

export async function publicHttps(hooks: NetworkHooks, target: Route) {
  const paths = hooks.config().tls
  if (!paths) return
  const certFile = resolve(hooks.root, paths.certFile)
  const keyFile = resolve(hooks.root, paths.keyFile)
  let current: { server: Server; cert: Buffer; key: Buffer; port: number } | undefined
  let pending: Promise<number> | undefined
  let warned = false
  let stopped = false

  async function refresh() {
    const [cert, key] = await Promise.all([readFile(certFile), readFile(keyFile)])
    if (stopped) throw new Error('HTTPS stopped')
    if (current?.cert.equals(cert) && current.key.equals(key)) return current.port
    createSecureContext({ cert, key, minVersion: 'TLSv1.2' })
    const server = createServer({ cert, key, minVersion: 'TLSv1.2', handshakeTimeout: 5_000,
      headersTimeout: 10_000, requestTimeout: 300_000 }, (req, res) => proxyRequest(req, res, target))
    await listen(server, loopback, 0)
    if (stopped) {
      server.close()
      throw new Error('HTTPS stopped')
    }
    server.on('error', () => hooks.event('warn', 'Public HTTPS listener error'))
    const port = (server.address() as AddressInfo).port
    current?.server.close()
    current = { server, cert, key, port }
    hooks.change()
    return port
  }

  await refresh()
  return {
    port(): Promise<number> {
      pending ??= refresh().then(port => {
        warned = false
        return port
      }).catch(error => {
        if (stopped || !current) throw error
        if (!warned) hooks.event('warn', 'Public TLS renewal failed; retaining previous certificate')
        warned = true
        return current.port
      }).finally(() => { pending = undefined })
      return pending
    },
    stop() {
      stopped = true
      current?.server.close()
      current?.server.closeAllConnections()
    },
  }
}
