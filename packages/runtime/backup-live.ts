import { existsSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BackupHooks, Processes } from './contracts'

export const resumeSeconds = 5
const flushed = /^Saved the game[.!]?$/
const enabled = /^(?:Automatic saving is now enabled|Saving is already (?:turned on|enabled))[.!]?$/

function output(line: string) {
  return line.trim().replace(/^(?:\[[^\r\n\]]+\]\s*)+:\s*/, '')
}

function deadline(seconds: number, message: string) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error(message)), Math.min(seconds * 1000, 2 ** 31 - 1))
  return { signal: controller.signal, clear: () => clearTimeout(timer) }
}

function confirm(processes: Processes, id: string, command: string, expected: RegExp, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      unsubscribe()
      signal.removeEventListener('abort', abort)
    }
    const abort = () => { cleanup(); reject(signal.reason) }
    const unsubscribe = processes.subscribe(id, line => {
      if (!expected.test(output(line))) return
      cleanup()
      resolve()
    })
    signal.addEventListener('abort', abort, { once: true })
    try { processes.send(id, command) } catch (error) {
      cleanup()
      reject(error)
    }
  })
}

export function liveSaves(hooks: BackupHooks, directory: string, startDeadline = deadline) {
  const active = new Set<string>()
  const retryAt = new Map<string, number>()
  const processes = hooks.processes
  const marker = (id: string) => join(directory, `saves-paused-${id}`)

  async function enable(id: string) {
    const resume = startDeadline(resumeSeconds, 'Minecraft did not confirm save-on')
    try {
      await confirm(processes, id, 'save-on', enabled, resume.signal)
      unlinkSync(marker(id))
      retryAt.delete(id)
    } catch (error) {
      retryAt.set(id, Date.now() + 30_000)
      hooks.event('error', 'Could not confirm Minecraft saves were re-enabled; recovery pending', id)
      throw new Error('Minecraft saves may still be suspended; recovery pending', { cause: error })
    } finally {
      resume.clear()
    }
  }

  async function recover(id: string) {
    if (active.has(id) || (retryAt.get(id) ?? 0) > Date.now() || !existsSync(marker(id))) return
    const state = processes.state(id).status
    if (state === 'stopped' || state === 'failed') {
      try {
        unlinkSync(marker(id))
        retryAt.delete(id)
        hooks.event('warn', 'Recovered interrupted live backup; the stopped instance has no suspended saves', id)
      } catch {
        retryAt.set(id, Date.now() + 30_000)
        hooks.event('error', 'Could not clear save recovery marker for stopped server', id)
      }
      return
    }
    if (state !== 'running') return
    active.add(id)
    try {
      await enable(id)
      hooks.event('warn', 'Recovered Minecraft saves after interrupted backup', id)
    } catch {
      // enable() records the failure and schedules a retry.
    } finally {
      active.delete(id)
    }
  }

  return {
    recover,
    async run<T>(id: string, seconds: number, signal: AbortSignal, work: (signal: AbortSignal) => Promise<T>) {
      signal.throwIfAborted()
      if (active.has(id) || existsSync(marker(id))) throw new Error('Minecraft save recovery is pending')
      const initial = processes.state(id)
      if (initial.status === 'stopped' || initial.status === 'failed') {
        const started = new AbortController()
        const guarded = AbortSignal.any([signal, started.signal])
        const check = () => {
          const { status } = processes.state(id)
          if (status !== 'stopped' && status !== 'failed') {
            started.abort(new Error('Server began changing state during stopped backup'))
          }
        }
        const watch = setInterval(check, 500)
        try {
          const result = await work(guarded)
          check()
          guarded.throwIfAborted()
          return result
        } finally { clearInterval(watch) }
      }
      if (initial.status !== 'running') {
        throw new Error('Server is changing state; retry the backup when stable')
      }

      active.add(id)
      const limit = startDeadline(seconds, 'Minecraft save suspension timed out')
      const disconnected = new AbortController()
      const suspended = AbortSignal.any([signal, limit.signal, disconnected.signal])
      const connected = () => {
        const current = processes.state(id)
        if (current.status !== 'running' || current.startedAt !== initial.startedAt) {
          disconnected.abort(new Error('Minecraft disconnected during live backup'))
        }
      }
      const poll = setInterval(connected, 500)
      let attempted = false
      let failed = false
      try {
        writeFileSync(marker(id), '', { flag: 'wx', mode: 0o600 })
        attempted = true
        processes.send(id, 'save-off')
        await confirm(processes, id, 'save-all flush', flushed, suspended)
        connected()
        suspended.throwIfAborted()
        const result = await work(suspended)
        connected()
        suspended.throwIfAborted()
        return result
      } catch (error) {
        failed = true
        throw error
      } finally {
        limit.clear()
        clearInterval(poll)
        try {
          if (attempted) await enable(id)
        } catch (error) {
          // Keep the original cancellation/transfer failure; enable() already emitted a separate recovery event.
          if (!failed) throw error
        } finally {
          active.delete(id)
        }
      }
    },
  }
}
