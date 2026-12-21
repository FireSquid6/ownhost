import { expect, test } from 'bun:test'
import type { Client } from '../common'
import { watchReplay, type ReplayUpdate } from './terminal-replay'

type StreamEvent = Parameters<Parameters<Client['stream']>[0]>[0]

function fixture() {
  const requests: ReturnType<typeof Promise.withResolvers<string[]>>[] = []
  const scheduled = new Set<() => void>()
  const published: ReplayUpdate[] = []
  let receive: Parameters<Client['stream']>[0] | undefined
  const client: Parameters<typeof watchReplay>[0] = {
    call(action, args) {
      expect(action).toBe('console.logs')
      expect(args).toEqual({ id: 'survival', render: 'webterm' })
      const response = Promise.withResolvers<string[]>()
      requests.push(response)
      return response.promise
    },
    stream(cb) {
      receive = cb
      return () => {
        receive = undefined
      }
    },
  }
  const close = watchReplay(
    client,
    'survival',
    (update) => published.push(update),
    (task) => {
      scheduled.add(task)
      return () => {
        scheduled.delete(task)
      }
    },
  )
  return {
    close,
    published,
    requests,
    scheduled,
    emit: (event: StreamEvent) => receive?.(event),
    flush() {
      for (const task of [...scheduled]) {
        scheduled.delete(task)
        task()
      }
    },
  }
}

test('coalesces live notifications and refreshes after change/reconnect without overlap', async () => {
  const replay = fixture()
  expect(replay.requests).toHaveLength(1)
  for (let count = 0; count < 10_000; count++) replay.emit({ type: 'log', server: 'survival', line: 'log' })
  expect(replay.scheduled.size).toBe(0)

  const initial = replay.requests[0]!
  initial.resolve(['initial'])
  await initial.promise
  expect(replay.published).toEqual([{ lines: ['initial'] }])
  expect(replay.scheduled.size).toBe(1)
  replay.flush()
  expect(replay.requests).toHaveLength(2)
  const live = replay.requests[1]!
  live.resolve(['live'])
  await live.promise
  replay.emit({ type: 'log', server: 'different', line: 'ignore' })
  expect(replay.scheduled.size).toBe(0)

  replay.emit({ type: 'change' })
  replay.flush()
  expect(replay.requests).toHaveLength(3)
  const reconnected = replay.requests[2]!
  replay.close()
  reconnected.resolve(['stale'])
  await reconnected.promise
  expect(replay.published).toEqual([{ lines: ['initial'] }, { lines: ['live'] }])
})

test('reports a rejected replay and cancels queued work on disconnect', async () => {
  const replay = fixture()
  const initial = replay.requests[0]!
  initial.reject(new Error('Unauthorized'))
  await expect(initial.promise).rejects.toThrow('Unauthorized')
  expect(replay.published).toEqual([{ error: 'Unauthorized' }])
  replay.emit({ type: 'change' })
  expect(replay.scheduled.size).toBe(1)
  replay.close()
  replay.flush()
  expect(replay.requests).toHaveLength(1)
})
