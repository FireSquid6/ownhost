import type { Database } from 'bun:sqlite'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { desc, eq } from 'drizzle-orm'
import { message, type EventRecord, type Job } from '../common'
import type { Progress } from './contracts'

const jobTable = sqliteTable('jobs', {
  id: text().primaryKey(),
  createdAt: integer().notNull(),
  data: text({ mode: 'json' }).$type<Job>().notNull(),
})
const eventTable = sqliteTable('events', {
  id: integer().primaryKey(),
  time: integer().notNull(),
  level: text().$type<EventRecord['level']>().notNull(),
  message: text().notNull(),
  server: text(),
})
const schedules = sqliteTable('schedules', { server: text().primaryKey(), at: integer().notNull() })

export function historyStore(sqlite: Database) {
  const version = sqlite.query('PRAGMA user_version').get() as { user_version: number }
  if (version.user_version > 1) throw Error('This installation needs a newer version of Ownhost')
  if (version.user_version === 0)
    sqlite.transaction(() =>
      sqlite.exec(`
    CREATE TABLE jobs(id TEXT PRIMARY KEY, createdAt INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE INDEX jobs_order ON jobs(createdAt);
    CREATE TABLE events(id INTEGER PRIMARY KEY, time INTEGER NOT NULL, level TEXT NOT NULL,message TEXT NOT NULL,server TEXT);
    CREATE TABLE schedules(server TEXT PRIMARY KEY, at INTEGER NOT NULL);
    PRAGMA user_version=1;
  `),
    )()
  const db = drizzle(sqlite)
  return {
    get(id: string) {
      const row = db.select().from(jobTable).where(eq(jobTable.id, id)).get()
      if (!row) throw Error('Job not found')
      return row.data
    },
    recent(limit = 100) {
      return db
        .select()
        .from(jobTable)
        .orderBy(desc(jobTable.createdAt))
        .limit(limit)
        .all()
        .map((row) => row.data)
    },
    pending: () =>
      sqlite
        .query<
          { id: string },
          []
        >("SELECT id FROM jobs WHERE json_extract(data,'$.state') IN ('running','queued')")
        .all(),
    save(data: Job) {
      db.insert(jobTable)
        .values({ id: data.id, createdAt: data.createdAt, data })
        .onConflictDoUpdate({ target: jobTable.id, set: { data } })
        .run()
    },
    record(event: Omit<EventRecord, 'id'>) {
      db.insert(eventTable).values(event).run()
    },
    events(): EventRecord[] {
      return db
        .select()
        .from(eventTable)
        .orderBy(desc(eventTable.id))
        .limit(200)
        .all()
        .map((row) => ({ ...row, server: row.server ?? undefined }))
    },
    lastSchedule(server: string) {
      return db.select().from(schedules).where(eq(schedules.server, server)).get()?.at
    },
    setLastSchedule(server: string, at: number) {
      db.insert(schedules)
        .values({ server, at })
        .onConflictDoUpdate({ target: schedules.server, set: { at } })
        .run()
    },
    clearSchedule(server: string) {
      db.delete(schedules).where(eq(schedules.server, server)).run()
    },
  }
}

type Task = {
  job: Job
  controller: AbortController
  work: (progress: Progress) => Promise<unknown>
  scheduled: boolean
  release: () => void
}
export function jobs(store: ReturnType<typeof historyStore>, change: () => void) {
  const pending: Task[] = []
  const active = new Map<string, Task>()
  const running = new Set<Promise<void>>()
  let busy = false,
    closing = false
  function event(level: EventRecord['level'], message: string, server?: string) {
    store.record({ time: Date.now(), level, message, server })
    change()
  }
  for (const { id } of store.pending()) {
    const job = store.get(id)
    store.save({ ...job, state: 'interrupted', message: 'Runtime restarted' })
    event('warn', `${job.action} interrupted`, job.server)
  }
  function save(job: Job) {
    store.save(job)
    change()
  }
  function finish(task: Task, state: Job['state'], detail: string) {
    const { job } = task
    job.state = state
    job.message = detail
    save(job)
    active.delete(job.id)
    task.release()
    event(state === 'failed' ? 'error' : 'info', `${job.action}: ${detail}`, job.server)
  }
  async function run(task: Task) {
    const { job, controller } = task
    job.state = 'running'
    job.message = 'Running'
    save(job)
    const { signal } = controller
    try {
      job.result = await task.work({
        signal,
        update(percent, detail) {
          job.progress = percent
          job.message = detail
          save(job)
        },
      })
      job.progress = 100
      finish(task, 'succeeded', 'Completed')
    } catch (error) {
      finish(task, signal.aborted ? 'cancelled' : 'failed', message(error))
    }
  }
  function execute(task: Task, serialized: boolean) {
    const promise = run(task).finally(() => {
      running.delete(promise)
      if (serialized) {
        busy = false
        pump()
      }
    })
    running.add(promise)
  }
  function pump() {
    if (busy || closing) return
    const task = pending.shift()
    if (!task) return
    busy = true
    execute(task, true)
  }
  const cancellable = new Set([
    'backups.create',
    'backups.restore',
    'servers.start',
    'java.install',
    'software.install',
  ])
  function cancel(id: string) {
    const task = active.get(id)
    if (!task) throw Error('Job not active')
    const index = pending.indexOf(task)
    if (index >= 0) {
      pending.splice(index, 1)
      finish(task, 'cancelled', 'Cancelled before start')
    } else if (cancellable.has(task.job.action)) task.controller.abort()
    else throw Error('Cannot safely cancel this running job')
    return store.get(id)
  }
  return {
    event,
    cancel,
    active(server: string, action?: string) {
      return [...active.values()].some(
        (task) => task.job.server === server && (!action || task.job.action === action),
      )
    },
    provisioning() {
      return [...active.values()].some(({ job }) =>
        ['java.install', 'software.install', 'servers.start', 'servers.restart'].includes(job.action),
      )
    },
    submit(
      action: string,
      server: string | undefined,
      work: Task['work'],
      scheduled = false,
      release = () => {},
    ) {
      if (closing) throw Error('Runtime shutting down')
      const job: Job = {
        id: crypto.randomUUID(),
        action,
        server,
        state: 'queued',
        progress: 0,
        createdAt: Date.now(),
        message: 'Queued',
      }
      const task = { job, work, scheduled, controller: new AbortController(), release }
      active.set(job.id, task)
      save(job)
      if (action.startsWith('backups.')) {
        const before = scheduled ? -1 : pending.findIndex((other) => other.scheduled)
        pending.splice(before === -1 ? pending.length : before, 0, task)
        pump()
      } else execute(task, false)
      return { ...job }
    },
    async stop() {
      closing = true
      for (const task of [...pending]) cancel(task.job.id)
      for (const task of active.values()) if (cancellable.has(task.job.action)) task.controller.abort()
      await Promise.allSettled(running)
    },
  }
}
