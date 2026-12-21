import { Database } from 'bun:sqlite'
import { test, expect } from 'bun:test'
import { historyStore, jobs } from './jobs'

test('serialized work prioritizes manual backups, supports safe cancellation and persists results', async () => {
  using db = new Database(':memory:')
  const store = historyStore(db)
  const queue = jobs(store, () => {})
  const gate = Promise.withResolvers<void>()
  const finished = Promise.withResolvers<void>()
  const order: string[] = []
  const first = queue.submit('backups.create', 'world', async (progress) => {
    progress.update(25, 'Uploading')
    await gate.promise
    return ['snapshot']
  })
  expect(store.get(first.id).progress).toBe(25)
  queue.submit(
    'backups.prune',
    'world',
    async () => {
      order.push('prune')
    },
    true,
    finished.resolve,
  )
  queue.submit('backups.create', 'other', async () => {
    order.push('manual')
  })
  const cancelled = queue.submit('backups.restore', 'other', async () => {
    throw Error('should never execute')
  })
  expect(queue.cancel(cancelled.id).state).toBe('cancelled')
  expect(order).toEqual([])
  gate.resolve()
  await finished.promise
  expect(order).toEqual(['manual', 'prune'])
  await queue.stop()
  expect(historyStore(db).get(first.id)).toMatchObject({ state: 'succeeded', result: ['snapshot'] })
})

test('interrupted and failed jobs are not reported as successful', async () => {
  using db = new Database(':memory:')
  const store = historyStore(db)
  store.save({
    id: 'interrupted',
    createdAt: 0,
    progress: 15,
    action: 'servers.start',
    state: 'running',
    message: 'Starting',
  })
  const queue = jobs(store, () => {})
  expect(store.get('interrupted').state).toBe('interrupted')
  const failed = queue.submit('servers.stop', 'server', async () => {
    throw Error('Server unavailable')
  })
  const pending = queue.submit(
    'backups.create',
    'world',
    async ({ signal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
  )
  queue.cancel(pending.id)
  await queue.stop()
  expect(store.get(failed.id).state).toBe('failed')
  expect(store.get(pending.id).state).toBe('cancelled')
  expect(
    store.events().some((event) => event.level === 'error' && event.message.includes('Server unavailable')),
  ).toBe(true)
})
