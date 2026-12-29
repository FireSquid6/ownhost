import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

let database: ReturnType<typeof connect> | undefined
function connect(url: string) {
  return drizzle(postgres(url, { max: 5, prepare: false, connect_timeout: 8, idle_timeout: 20 }), { schema })
}

export function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`Missing ${name}`)
  return value
}

export function db() {
  return database ??= connect(required('DATABASE_URL'))
}

export type Transaction = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0]
