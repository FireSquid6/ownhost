import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { totalmem } from 'node:os'
import { id as idSchema, message, type ServerConfig } from '../common'
import type { Hooks, Processes, Progress } from './contracts'
import { launch, leasePath } from './process-guard'
import { launchCommand } from './process-launch'
import { enforceProperties } from './process-properties'
import { assertPortFree, probe, type Players } from './process-readiness'

const maxLogLines = 500
const maxLogCharacters = 256 * 1024
const healthyMs = 60_000
const stopGraceMs = 15_000
const readyPollMs = 250
const playerPollMs = 15_000

type View = ReturnType<Processes['state']>
type Session = ReturnType<typeof launch>
type Run = {
  config: ServerConfig
  stop: AbortController
  ready: PromiseWithResolvers<void>
  done: Promise<void>
  session?: Session
}
type Clock = { now(): number; after(ms: number, action: () => void): () => void }
type Slot = {
  view: View
  run?: Run
  stranded?: Session
  lines: string[]
  characters: number
  listeners: Set<(line: string) => void>
}

function withSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

function delay(clock: Clock, ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    const cancel = clock.after(ms, () => {
      signal.removeEventListener('abort', abort)
      resolve()
    })
    function abort() {
      cancel()
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

async function waitForExit(session: Session, ms: number) {
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), ms)
  try {
    await withSignal(session.drained, timeout.signal)
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

const wallClock: Clock = {
  now: () => performance.timeOrigin + performance.now(),
  after(ms, action) {
    const timer = setTimeout(action, ms)
    return () => clearTimeout(timer)
  },
}

export function processes(hooks: Hooks): Processes {
  return processesWithClock(hooks, wallClock)
}

export function processesWithClock(hooks: Hooks, clock: Clock): Processes {
  const slots = new Map<string, Slot>()
  const root = resolve(hooks.root)
  let closing = false

  function slotFor(id: string) {
    let slot = slots.get(id)
    if (!slot) {
      slot = { view: { status: 'stopped' }, lines: [], characters: 0, listeners: new Set() }
      slots.set(id, slot)
    }
    return slot
  }

  function state(slot: Slot, view: View) {
    slot.view = view
    hooks.change()
  }

  function log(id: string, slot: Slot, line: string) {
    slot.lines.push(line)
    slot.characters += line.length
    while (slot.lines.length > maxLogLines || slot.characters > maxLogCharacters) {
      slot.characters -= slot.lines.shift()!.length
    }
    hooks.log(id, line)
    for (const listener of slot.listeners) {
      try {
        listener(line)
      } catch {
        slot.listeners.delete(listener)
        hooks.event('warn', 'Disconnected a failing console subscriber', id)
      }
    }
  }

  async function awaitReady(config: ServerConfig, signal: AbortSignal) {
    while (!signal.aborted) {
      try {
        return await probe(config, signal)
      } catch {
        await delay(wallClock, readyPollMs, signal)
      }
    }
    throw signal.reason
  }

  async function startAttempt(
    id: string, slot: Slot, config: ServerConfig, run: Run, signal: AbortSignal, progress?: Progress,
  ) {
    signal.throwIfAborted()
    mkdirSync(join(root, '.process-locks'), { mode: 0o700, recursive: true })
    const session = launch(leasePath(root, id), line => log(id, slot, line))
    run.session = session
    await withSignal(session.locked, signal)
    const alive = AbortSignal.any([signal, session.exited])
    const data = realpathSync(join(root, 'servers', id, 'data'))
    const command = await launchCommand(root, data, config, {
      signal: alive,
      update: (percent, message) => progress?.update(10 + percent * 0.4, message),
    })
    // shortcut: preflight cannot reserve the listener; revisit if launchers can hand off a bound socket.
    await withSignal(assertPortFree(config.minecraft), alive)
    alive.throwIfAborted()
    enforceProperties(command.cwd, config.minecraft)
    if (command.cwd !== data && config.launch.mode !== 'custom' && hooks.config().eulaAccepted) {
      try {
        writeFileSync(join(command.cwd, 'eula.txt'), 'eula=true\n', { flag: 'wx', mode: 0o600 })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
    session.go(command)
    progress?.update(50, 'Waiting for Minecraft readiness')
    return { session, players: await awaitReady(config, alive) }
  }

  async function monitor(slot: Slot, config: ServerConfig, session: Session, stop: AbortSignal) {
    const signal = AbortSignal.any([session.exited, stop])
    while (!signal.aborted) {
      await delay(clock, playerPollMs, signal)
      if (config.readiness === 'tcp') continue
      let players: Players
      try {
        players = await probe(config, signal)
      } catch {
        // A status sample can be unavailable without the process having exited.
        players = {}
      }
      if (signal.aborted) break
      if (players.players !== slot.view.players || players.maxPlayers !== slot.view.maxPlayers) {
        state(slot, { ...slot.view, players: players.players, maxPlayers: players.maxPlayers })
      }
    }
  }

  async function dispose(id: string, session: Session, graceful: boolean) {
    if (graceful && session.launched() && !session.exited.aborted) {
      try {
        session.send('stop')
        if (await waitForExit(session, stopGraceMs)) return
        hooks.event('warn', 'Graceful stop timed out; terminating server process group', id)
      } catch (error) {
        hooks.event('warn', `Graceful stop failed: ${message(error)}`, id)
      }
    }
    session.closeOwner()
    if (await waitForExit(session, stopGraceMs)) return
    session.closeStreams()
    throw new Error('Process supervisor did not exit; refusing to launch another server')
  }

  async function supervise(id: string, slot: Slot, config: ServerConfig, run: Run, progress?: Progress) {
    const stop = run.stop.signal
    let attempts = 0
    let pending = progress
    while (!stop.aborted) {
      let startedAt: number | undefined
      let failure: string | undefined
      const deadline = new AbortController()
      const cancelTimeout = clock.after(config.startupTimeoutSeconds * 1000, () => {
        deadline.abort(new Error('Minecraft startup timed out'))
      })
      const startup = AbortSignal.any([stop, deadline.signal])
      try {
        pending?.update(10, 'Preparing server launch')
        const { session, players } = await startAttempt(id, slot, config, run, startup, pending)
        startup.throwIfAborted()
        session.exited.throwIfAborted()
        cancelTimeout()
        startedAt = clock.now()
        state(slot, { status: 'running', startedAt: Math.floor(startedAt), ...players })
        hooks.event('info', 'Server ready', id)
        pending?.update(100, 'Server ready')
        pending = undefined
        run.ready.resolve()
        await monitor(slot, config, session, stop)
      } catch (error) {
        if (!stop.aborted && !run.session?.exited.aborted) failure = message(error)
        if (deadline.signal.aborted && startedAt === undefined) failure = message(deadline.signal.reason)
      } finally {
        cancelTimeout()
        const session = run.session
        if (session) {
          try {
            await dispose(id, session, stop.aborted)
          } catch (error) {
            slot.stranded = session
            throw error
          }
          if (!stop.aborted && startedAt === undefined) {
            failure ??= `Server did not become ready: ${session.detail()}`
          } else if (!stop.aborted && !session.cleanExit()) {
            failure ??= session.detail()
          }
          run.session = undefined
        }
      }
      if (stop.aborted) break
      if (failure) hooks.event('error', failure, id)
      else hooks.event('info', 'Server exited normally', id)
      const { policy, maxAttempts, delaySeconds } = config.restart
      const retry = policy === 'always' || (policy === 'on-failure' && failure !== undefined)
      if (!retry) {
        state(slot, failure ? { status: 'failed', error: failure } : { status: 'stopped' })
        if (failure) run.ready.reject(new Error(failure))
        return
      }
      if (startedAt !== undefined && clock.now() - startedAt >= healthyMs) attempts = 0
      if (attempts >= maxAttempts) {
        const exhausted = `Restart retries exhausted${failure ? `: ${failure}` : ''}`
        hooks.event('error', exhausted, id)
        state(slot, { status: 'failed', error: exhausted })
        run.ready.reject(new Error(exhausted))
        return
      }
      attempts++
      const retryMessage = `Retry ${attempts}/${maxAttempts} in ${delaySeconds}s`
      hooks.event('warn', retryMessage, id)
      state(slot, { status: 'restarting', error: failure })
      pending?.update(0, retryMessage)
      await delay(clock, delaySeconds * 1000, stop).catch(() => {})
    }
    state(slot, { status: 'stopped' })
    run.ready.reject(stop.reason)
  }

  async function stop(id: string) {
    const slot = slots.get(id)
    if (!slot) return
    const run = slot.run
    if (run) {
      if (!run.stop.signal.aborted) {
        state(slot, { status: 'stopping' })
        run.stop.abort(new Error('Server start cancelled by stop'))
      }
      await run.done
      if (slot.stranded && !slot.stranded.exited.aborted) {
        throw new Error('Process supervisor is still active')
      }
      return
    }
    if (slot.stranded && !slot.stranded.exited.aborted) {
      throw new Error(slot.view.error ?? 'Process supervisor is still active')
    }
    if (slot.view.status !== 'stopped') state(slot, { status: 'stopped' })
  }

  return {
    state: id => ({ ...(slots.get(id)?.view ?? { status: 'stopped' }) }),
    runningConfig: id => slots.get(id)?.run?.config,
    pid(id) {
      const session = slots.get(id)?.run?.session
      return session?.exited.aborted ? undefined : session?.pid
    },
    async start(id, progress) {
      if (closing) throw new Error('Runtime is shutting down')
      if (!idSchema.safeParse(id).success) throw new Error('Invalid server ID')
      const servers = hooks.servers()
      const config = servers.find(server => server.id === id)?.config
      if (!config) throw new Error('Server not found')
      const slot = slotFor(id)
      if (slot.view.status === 'running') return
      if (slot.run) throw new Error('A server lifecycle operation is already in progress')
      if (slot.stranded && !slot.stranded.exited.aborted) {
        throw new Error('Previous process supervisor is still active')
      }
      slot.stranded = undefined
      progress?.signal.throwIfAborted()
      const activeMB = servers.reduce((sum, server) => (
        server.id === id || slots.get(server.id)?.run ? sum + server.config.memoryMB : sum
      ), 0)
      if (activeMB * 1024 ** 2 > totalmem()) {
        hooks.event('warn', 'Configured server heaps exceed physical memory', id)
      }
      const controller = new AbortController()
      const ready = Promise.withResolvers<void>()
      const abort = () => {
        if (controller.signal.aborted) return
        state(slot, { status: 'stopping' })
        controller.abort(progress?.signal.reason)
      }
      progress?.signal.addEventListener('abort', abort, { once: true })
      const run: Run = {
        config,
        stop: controller,
        ready,
        done: Promise.resolve().then(() => supervise(id, slot, config, run, progress)).catch(error => {
          const detail = message(error)
          const stranded = slot.stranded && !slot.stranded.exited.aborted
          state(slot, { status: stranded ? 'stopping' : 'failed', error: detail })
          hooks.event('error', detail, id)
          ready.reject(error)
        }).finally(() => {
          progress?.signal.removeEventListener('abort', abort)
          slot.run = undefined
        }),
      }
      slot.run = run
      state(slot, { status: 'starting' })
      // A startup job's cancellation no longer owns the process once readiness succeeds.
      return ready.promise.finally(() => progress?.signal.removeEventListener('abort', abort))
    },
    stop,
    async shutdown() {
      closing = true
      const results = await Promise.allSettled(Array.from(slots.keys(), stop))
      const failure = results.find(result => result.status === 'rejected')
      if (failure) throw failure.reason
    },
    send(id, command) {
      if (typeof command !== 'string' || !command.trim() || /[\r\n\0]/.test(command) ||
          Buffer.byteLength(command) > 4096) {
        throw new Error('A console command must be a single non-empty line of up to 4096 bytes')
      }
      const slot = slots.get(id)
      if (slot?.view.status !== 'running' || !slot.run?.session) throw new Error('Server is not running')
      slot.run.session.send(command)
    },
    logs: id => [...slots.get(id)?.lines ?? []],
    subscribe(id, listener) {
      const listeners = slotFor(id).listeners
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
