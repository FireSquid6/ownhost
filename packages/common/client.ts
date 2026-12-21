import { treaty } from '@elysiajs/eden'
import type { Api } from '../runtime/api'
import type { Action, Args, Client, Result, Snapshot } from './index'

function failure(value: unknown, status: number) {
  const text =
    value && typeof value === 'object' && 'error' in value
      ? String(value.error)
      : value instanceof Error
        ? value.message
        : String(value ?? `HTTP ${status}`)
  return Object.assign(new Error(text), { status })
}
function unwrap<T>(response: { data: T | null; error: { value: unknown } | null; status: number }): T {
  if (response.error) throw failure(response.error.value, response.status)
  if (response.data === null) throw failure('Empty response', response.status)
  return response.data
}
export function client(options: { url?: string; token?: string; socket?: string } = {}): Client {
  const browser = !options.url && !options.socket
  const url = (options.url ?? (browser ? location.origin : 'http://localhost')).replace(/\/$/, '')
  const headers: Record<string, string> = { 'x-ownhost': '1' }
  if (options.token) headers.authorization = `Bearer ${options.token}`
  const transport = { redirect: 'error' as const, ...(options.socket ? { unix: options.socket } : {}) }
  const api = treaty<Api>(url, { headers, fetch: transport, parseDate: false }).api
  async function transfer(args: Args, body?: Blob | ReadableStream<Uint8Array>) {
    const response = await fetch(`${url}/api/transfer?args=${encodeURIComponent(JSON.stringify(args))}`, {
      ...transport,
      headers,
      method: body ? 'PUT' : 'GET',
      body,
    })
    if (!response.ok) throw failure(await response.text(), response.status)
    return response
  }
  return {
    async overview(): Promise<Snapshot> {
      return unwrap(await api.overview.get())
    },
    async login(email, password, code) {
      return unwrap(await api.login.post({ email, password, code, browser }))
    },
    async call<A extends Action, P extends Args>(action: A, args?: P) {
      return unwrap(await api.call.post({ action, args: args ?? {} })).result as Result<A, P>
    },
    download: (args) => transfer(args),
    async upload(args, body) {
      await transfer(args, body)
    },
    stream(onEvent, onError) {
      const controller = new AbortController()
      let timer: ReturnType<typeof setTimeout> | undefined
      let socket: WebSocket | undefined
      const stopped = () => controller.signal.aborted
      function retry() {
        if (!stopped()) timer = setTimeout(connect, 1500)
      }
      async function local() {
        const response = await fetch(`${url}/api/events`, {
          ...transport,
          headers,
          signal: controller.signal,
        })
        if (!response.ok || !response.body) throw failure(await response.text(), response.status)
        let buffer = ''
        const decoder = new TextDecoder()
        const reader = response.body.getReader()
        while (!stopped()) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop()!
          for (const line of lines) if (line) onEvent(JSON.parse(line))
        }
        retry()
      }
      function connect() {
        if (options.socket) {
          void local().catch((error) => {
            if (!stopped()) {
              onError?.(error)
              retry()
            }
          })
          return
        }
        const target = `${url.replace(/^http/, 'ws')}/api/live`
        const BunSocket = WebSocket as unknown as new (
          url: string,
          options: Bun.WebSocketOptions,
        ) => WebSocket
        socket = browser ? new WebSocket(target) : new BunSocket(target, { headers })
        socket.onmessage = (event) => onEvent(JSON.parse(event.data))
        socket.onclose = (event) => {
          if (stopped()) return
          if (event.code === 1008) {
            onError?.(failure('Unauthorized', 401))
            return
          }
          retry()
        }
        socket.onerror = () => {
          if (!stopped()) onError?.(new Error('Stream connection failed'))
        }
      }
      connect()
      return () => {
        controller.abort()
        clearTimeout(timer)
        socket?.close()
      }
    },
  }
}
