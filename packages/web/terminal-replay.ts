import { message, type Client } from '../common'
import type { TerminalLine } from './terminal-view'

export type ReplayUpdate = { lines: TerminalLine[] } | { error: string }
type Schedule = (callback: () => void) => () => void

function coalesce(callback: () => void) {
  const timer = setTimeout(callback, 200)
  return () => clearTimeout(timer)
}

export function watchReplay(
  client: {
    stream: Client['stream']
    call(action: 'console.logs', args: { id: string; render: 'webterm' }): Promise<TerminalLine[]>
  },
  id: string,
  publish: (update: ReplayUpdate) => void,
  schedule: Schedule = coalesce,
) {
  let closed = false
  let fetching = true
  let dirty = false
  let cancelRefresh: (() => void) | undefined

  function queueRefresh() {
    if (closed || fetching || cancelRefresh || !dirty) return
    cancelRefresh = schedule(() => {
      cancelRefresh = undefined
      void refresh()
    })
  }

  async function refresh() {
    fetching = true
    dirty = false
    try {
      // shortcut: replay the bounded window until sustained log volume warrants styled deltas.
      const lines: TerminalLine[] = await client.call('console.logs', { id, render: 'webterm' })
      if (!closed) publish({ lines })
    } catch (error) {
      if (!closed) publish({ error: message(error) })
    } finally {
      fetching = false
      queueRefresh()
    }
  }

  const unsubscribe = client.stream(
    (event) => {
      if (event.type === 'log' && event.server !== id) return
      dirty = true
      queueRefresh()
    },
    (error) => {
      if (!closed) publish({ error: message(error) })
    },
  )
  void refresh()
  return () => {
    closed = true
    cancelRefresh?.()
    unsubscribe()
  }
}
