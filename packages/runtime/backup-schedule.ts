import { CronExpressionParser } from 'cron-parser'
import type { BackupHooks } from './contracts'

interface Cursor { expression: string; at?: number }

export function backupSchedule(hooks: BackupHooks) {
  const cursors = new Map<string, Cursor>()
  const following = (expression: string, now: number) =>
    CronExpressionParser.parse(expression, { currentDate: now, tz: 'UTC' }).next().getTime()

  function tick(now = Date.now()) {
    const defaults = hooks.config().backups
    const enabled = new Set<string>()
    let changed = false
    for (const { id, config } of hooks.servers()) {
      const { schedule, destinations } = { ...defaults, ...config.backups }
      if (schedule === null || !destinations.length) continue
      enabled.add(id)
      const previous = cursors.get(id)
      try {
        if (previous?.expression !== schedule) {
          const baseline = previous ? now : hooks.lastSchedule(id) ?? now
          let cursor: Cursor
          try {
            cursor = { expression: schedule, at: following(schedule, baseline) }
          } catch {
            cursor = { expression: schedule }
            hooks.event('error', 'Invalid backup schedule; expected a cron expression in UTC', id)
          }
          if (cursor.at !== undefined && (previous || hooks.lastSchedule(id) === undefined)) {
            hooks.setLastSchedule(id, now)
          }
          cursors.set(id, cursor)
          changed = true
        }
        const cursor = cursors.get(id)!
        if (cursor.at === undefined || cursor.at > now) continue
        const at = following(schedule, now)
        hooks.enqueue(id)
        hooks.setLastSchedule(id, now)
        cursor.at = at
        changed = true
      } catch {
        if (cursors.get(id)?.expression === schedule) {
          hooks.event('error', 'Could not enqueue or record scheduled backup; will retry', id)
        } else {
          hooks.event('error', 'Could not initialize backup schedule; will retry', id)
        }
      }
    }
    for (const id of cursors.keys()) {
      if (enabled.has(id)) continue
      cursors.delete(id)
      changed = true
    }
    if (changed) hooks.change()
  }

  return {
    tick,
    next() {
      return Object.fromEntries([...cursors].flatMap(([id, cursor]) => cursor.at === undefined ? [] : [[id, cursor.at]]))
    },
  }
}