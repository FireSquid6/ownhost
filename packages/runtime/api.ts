import { Elysia } from 'elysia'
import { z } from 'zod'
import { requestSchema, message, type Action, type Args, type Snapshot } from '../common'
import type { Auth, Principal } from './contracts'

export interface Services {
  auth: Auth
  overview(): Snapshot
  call(user: Principal | null, action: Action, args: Args): Promise<unknown>
  upload(args: Args, body: ReadableStream<Uint8Array>): Promise<void>
  download(args: Args): Promise<Response>
}
export function api(services: Services, principals: WeakMap<Request, Principal | null>, secure: boolean) {
  function cookie(token: string) {
    const name = secure ? '__Host-ownhost' : 'ownhost'
    const flags = secure ? '; Secure' : ''
    const expiry = token ? '' : '; Max-Age=0'
    return `${name}=${token}; Path=/; HttpOnly; SameSite=Strict${flags}${expiry}`
  }
  return new Elysia({ prefix: '/api' })
    .onError(({ error, code, status }) => {
      if (code === 'NOT_FOUND') return status(404, { error: 'Not found' })
      if (code === 'PARSE' || code === 'VALIDATION') return status(400, { error: 'Invalid request' })
      return status(400, { error: message(error) })
    })
    .post(
      '/login',
      async ({ body, set, status }) => {
        try {
          const { token } = await services.auth.login(body.email, body.password, body.browser, body.code)
          if (!body.browser) return { token }
          set.headers['set-cookie'] = cookie(token)
          return {}
        } catch {
          return status(401, { error: 'Unauthorized: invalid credentials or invitation' })
        }
      },
      {
        body: z.strictObject({
          email: z.string(),
          password: z.string(),
          browser: z.boolean(),
          code: z.string().optional(),
        }),
      },
    )
    .get('/overview', () => services.overview())
    .post(
      '/call',
      async ({ request, body, set }) => {
        const user = principals.get(request)
        if (user === undefined) throw Error('Unauthorized')
        const result = await services.call(user, body.action, body.args)
        if (body.action === 'sessions.revoke' && body.args.id === 'current')
          set.headers['set-cookie'] = cookie('')
        return { result: result ?? null }
      },
      { body: requestSchema },
    )
}
export type Api = ReturnType<typeof api>
