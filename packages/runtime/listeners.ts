import { chmodSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { certificatePair } from './config'
import { z } from 'zod'
import { api, type Services } from './api'
import type { Principal } from './contracts'
import { message, type Config } from '../common'

const changed = JSON.stringify({ type: 'change' })
type Subscriber = { token?: string; send(data: string): void; close(): void }
type Connection = { token?: string; peer?: Subscriber }
export function live() {
  const clients = new Set<Subscriber>()
  let queued = false
  function broadcast(data: string) {
    for (const client of clients) client.send(data)
  }
  return {
    add(client: Subscriber) {
      clients.add(client)
      client.send(changed)
    },
    remove(client: Subscriber) {
      clients.delete(client)
    },
    authorize(valid: (token: string) => boolean) {
      for (const client of clients)
        if (client.token !== undefined && !valid(client.token)) {
          clients.delete(client)
          client.close()
        }
    },
    change() {
      if (queued) return
      queued = true
      queueMicrotask(() => {
        queued = false
        broadcast(changed)
      })
    },
    log(server: string, line: string) {
      broadcast(JSON.stringify({ type: 'log', server, line }))
    },
  }
}
function tokenOf(request: Request, secure: boolean) {
  const bearer = request.headers.get('authorization')
  if (bearer) return bearer.startsWith('Bearer ') ? bearer.slice(7) : ''
  const prefix = secure ? '__Host-ownhost=' : 'ownhost='
  return (
    request.headers
      .get('cookie')
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix))
      ?.slice(prefix.length) ?? ''
  )
}
function denied(error: string, status: number) {
  return Response.json({ error }, { status })
}
export function limiter(now = Date.now) {
  const windows = new Map<string, { until: number; attempts: number }>()
  return (address: string) => {
    const time = now()
    const entry = windows.get(address)
    if (entry && time < entry.until) return ++entry.attempts <= 12
    for (const [key, value] of windows) if (time >= value.until) windows.delete(key)
    if (windows.size >= 4096) return false
    windows.set(address, { until: time + 60000, attempts: 1 })
    return true
  }
}
export function listeners(
  root: string,
  config: Config,
  services: Services,
  events: ReturnType<typeof live>,
  html: string,
  report: (error: string) => void,
) {
  const socket = join(root, 'ownhost.sock')
  const { host, port, tls } = config.admin
  const allowed = limiter()
  function handlers(local: boolean) {
    const secure = !local && tls
    const principals = new WeakMap<Request, Principal | null>()
    const app = api(services, principals, secure)
    return {
      maxRequestBodySize: 1024 ** 4,
      websocket: {
        data: {} as Connection,
        maxPayloadLength: 1024,
        idleTimeout: 0,
        open(ws: Bun.ServerWebSocket<Connection>) {
          ws.data.peer = {
            token: ws.data.token,
            send(data) {
              if (ws.getBufferedAmount() > 1024 * 1024) ws.close(1013)
              else ws.send(data)
            },
            close() {
              ws.close(1008, 'Unauthorized')
            },
          }
          events.add(ws.data.peer)
        },
        message(ws: Bun.ServerWebSocket<Connection>) {
          ws.close(1008)
        },
        close(ws: Bun.ServerWebSocket<Connection>) {
          if (ws.data.peer) events.remove(ws.data.peer)
        },
      },
      async fetch(request: Request, server: Bun.Server<Connection>) {
        try {
          const url = new URL(request.url)
          const path = url.pathname
          const origin = request.headers.get('origin')
          const expected = `${secure ? 'https' : 'http'}://${request.headers.get('host')}`
          if (origin && (local || origin !== expected)) return denied('Origin not allowed', 403)
          if (!path.startsWith('/api/'))
            return new Response(html, {
              headers: {
                'content-type': 'text/html; charset=utf-8',
                'x-frame-options': 'DENY',
                'x-content-type-options': 'nosniff',
                'referrer-policy': 'no-referrer',
                'cache-control': 'no-store',
              },
            })
          const login = path === '/api/login' && request.method === 'POST'
          const token = local ? undefined : tokenOf(request, secure)
          const user = token ? services.auth.verify(token) : undefined
          if (!login && !local && !user) return denied('Unauthorized', 401)
          if (!local && !['GET', 'HEAD'].includes(request.method) && request.headers.get('x-ownhost') !== '1')
            return denied('Missing CSRF header', 403)
          if (login && !allowed(server.requestIP(request)?.address ?? 'local'))
            return denied('Too many attempts', 429)
          if (path === '/api/live') {
            if (!local && !origin && !request.headers.has('authorization'))
              return denied('Missing origin', 403)
            if (server.upgrade(request, { data: { token } })) return
            return denied('WebSocket upgrade required', 400)
          }
          if (local && path === '/api/events') {
            server.timeout(request, 0)
            let peer: Subscriber
            const encoder = new TextEncoder()
            return new Response(
              new ReadableStream({
                start(controller) {
                  peer = {
                    send(data) {
                      controller.enqueue(encoder.encode(`${data}\n`))
                    },
                    close() {
                      controller.close()
                    },
                  }
                  events.add(peer)
                },
                cancel() {
                  events.remove(peer)
                },
              }),
              { headers: { 'content-type': 'application/x-ndjson' } },
            )
          }
          if (path === '/api/transfer') {
            server.timeout(request, 0)
            const args = z
              .record(z.string(), z.unknown())
              .parse(JSON.parse(url.searchParams.get('args') ?? '{}'))
            if (request.method === 'GET') {
              const result = await services.download(args)
              result.headers.set('content-type', 'application/octet-stream')
              result.headers.set('x-content-type-options', 'nosniff')
              if (!result.headers.has('content-disposition'))
                result.headers.set('content-disposition', 'attachment')
              return result
            }
            if (request.method !== 'PUT') return denied('Expected GET or PUT', 405)
            await services.upload(args, request.body ?? new Blob([]).stream())
            return new Response(null, { status: 204 })
          }
          if (request.method === 'POST') {
            const size = Number(request.headers.get('content-length'))
            if (!size || size > (login ? 8192 : 4 * 1024 * 1024)) return denied('Invalid request length', 413)
          }
          principals.set(request, user ?? null)
          const response = await app.handle(request)
          response.headers.set('cache-control', 'no-store')
          return response
        } catch (error) {
          return new Response(message(error), { status: 400, headers: { 'content-type': 'text/plain' } })
        }
      },
    }
  }
  function certificates() {
    if (!tls || !config.tls) return undefined
    return certificatePair(root, config.tls)
  }
  let pair = certificates()
  const network = () =>
    Bun.serve<Connection>({ ...handlers(false), hostname: host, port, tls: pair, idleTimeout: 60 })
  let http = network()
  function localSocket() {
    try {
      rmSync(socket, { force: true })
      const server = Bun.serve<Connection>({ ...handlers(true), unix: socket })
      chmodSync(socket, 0o600)
      return server
    } catch (error) {
      void http.stop(true)
      throw error
    }
  }
  const unix = localSocket()
  const verify = () => events.authorize((token) => !!services.auth.verify(token))
  const refresh = setInterval(() => {
    verify()
    if (!tls) return
    try {
      const next = certificates()
      if (next && (!pair?.cert.equals(next.cert) || !pair.key.equals(next.key))) {
        const old = pair
        void http.stop(true)
        pair = next
        try {
          http = network()
        } catch (error) {
          pair = old
          http = network()
          throw error
        }
      }
    } catch (error) {
      report(`TLS renewal: ${message(error)}`)
    }
  }, 30000)
  return {
    verify,
    async stop() {
      clearInterval(refresh)
      await Promise.all([unix.stop(true), http.stop(true)])
      rmSync(socket, { force: true })
    },
  }
}
