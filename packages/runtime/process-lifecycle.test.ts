import { afterEach, expect, test } from 'bun:test'
import { EventEmitter, once } from 'node:events'
import { spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createConnection, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { configSchema, serverSchema, type ServerConfig } from '../common'
import { processes, processesWithClock } from './processes'
import { enforceProperties } from './process-properties'

const id = 'fixture'
const config = configSchema.parse({ eulaAccepted: true })
const cleanups: (() => Promise<unknown>)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function listener() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected TCP address')
  return { server, port: address.port, close: () => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve())
  }) }
}

function next(bus: EventEmitter, event: string, matches: (value: string) => boolean) {
  return new Promise<string>(resolve => {
    function onValue(value: string) {
      if (!matches(value)) return
      bus.off(event, onValue)
      resolve(value)
    }
    bus.on(event, onValue)
  })
}

function fakeClock() {
  let now = 0
  const pending = new Map<() => void, number>()
  return {
    now: () => now,
    after(ms: number, action: () => void) {
      pending.set(action, now + ms)
      return () => { pending.delete(action) }
    },
    advance(ms: number) {
      now += ms
      for (const [action, time] of pending) {
        if (time > now) continue
        pending.delete(action)
        action()
      }
    },
  }
}

async function fixture(options: Partial<ServerConfig> = {}, occupiedPort?: number, clock?: ReturnType<typeof fakeClock>) {
  const root = await mkdtemp(join(tmpdir(), 'ownhost-process '))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  const data = join(root, 'servers', id, 'data')
  await mkdir(data, { recursive: true })
  await copyFile(new URL('./process-fixture-server.ts', import.meta.url), join(data, 'fixture.ts'))
  let port = occupiedPort
  if (port === undefined) {
    const available = await listener()
    port = available.port
    await available.close()
  }
  const server = serverSchema.parse({
    name: 'Fixture', memoryMB: 384, minecraft: { port }, restart: { policy: 'never' },
    launch: {
      mode: 'custom', executable: process.execPath, javaPath: '/not-needed-for-custom-launch',
      args: ['{serverDir}/fixture.ts', options.readiness ?? 'ping', '{memory} {port} §世界; $HOME'],
      env: {
        FIXTURE: '{serverDir} 🌍', OWNHOST_PORT: 'not the configured port', PERL5OPT: '-MNonExistent',
      },
    },
    ...options,
  })
  const bus = new EventEmitter()
  const events: string[] = []
  const hooks: Parameters<typeof processes>[0] = {
    root, config: () => config,
    servers: () => [{ id, config: server, ...owner.state(id) }],
    event: (_, text) => { events.push(text); bus.emit('event', text) },
    change: () => bus.emit('state', owner.state(id).status),
    log: (_, line) => bus.emit('log', line),
  }
  const owner = clock ? processesWithClock(hooks, clock) : processes(hooks)
  cleanups.push(() => owner.shutdown())
  return {
    root, data, port, owner, events,
    line: (text: string) => next(bus, 'log', value => value.startsWith(text)),
    state: (status: string) => next(bus, 'state', value => value === status),
    start: () => owner.start(id),
    control: (command: string) => control(data, command),
  }
}

async function control(data: string, command: string) {
  const socket = createConnection(join(data, 'control.sock'))
  await once(socket, 'connect')
  socket.end(`${command}\n`)
}

async function holdChild(data: string) {
  const socket = createConnection(join(data, 'child.sock'))
  cleanups.push(async () => { socket.destroy() })
  const closed = once(socket, 'close')
  expect(String((await once(socket, 'data'))[0])).toBe('child alive\n')
  return { closed }
}

test('custom launch, managed properties, readiness, console replay and graceful stop', async () => {
  const fx = await fixture()
  const properties = join(fx.data, 'server.properties')
  await writeFile(properties, '# preserved\r\nserver-\\u0069p : old\r\nserver-\\\r\n port=1234\r\nmotd=Fixture\\\r\n')
  const contract = fx.line('contract:')
  const listening = fx.line('control ready')
  const childReady = fx.line('child ready')
  const progress: number[] = []
  const started = fx.owner.start(id, { signal: new AbortController().signal, update: percent => progress.push(percent) })
  await listening
  await childReady
  expect(fx.owner.state(id).status).toBe('starting')
  expect(fx.owner.runningConfig?.(id)?.launch.mode).toBe('custom')
  expect(() => fx.owner.send(id, 'say too soon')).toThrow('not running')
  expect(JSON.parse((await contract).slice('contract:'.length))).toEqual([
    fx.data, fx.data, fx.port, '384', `${fx.data} 🌍`, [`384 ${fx.port} §世界; $HOME`],
  ])
  expect(await readFile(properties, 'utf8')).toBe(`# preserved\r\nmotd=Fixture\\\r\n\r\nserver-ip=127.0.0.1\r\nserver-port=${fx.port}\r\n`)
  enforceProperties(fx.data, { bind: '127.0.0.1', port: fx.port })
  expect(await readFile(properties, 'utf8')).toContain(`server-port=${fx.port}\r\n`)
  const child = await holdChild(fx.data)
  await fx.control('ready')
  await started
  expect(progress).toEqual([10, 50, 100])
  expect(fx.owner.state(id)).toMatchObject({ status: 'running', players: 1, maxPlayers: 9 })
  expect(fx.owner.pid?.(id)).toBeGreaterThan(0)

  const first: string[] = []
  const second: string[] = []
  const unsubscribe = fx.owner.subscribe(id, line => first.push(line))
  fx.owner.subscribe(id, line => second.push(line))
  const delivered = fx.line('stdin:')
  expect(() => fx.owner.send(id, 'one\ntwo')).toThrow('single non-empty line')
  fx.owner.send(id, '  say §世界  ')
  expect(await delivered).toBe('stdin:  say §世界  ')
  unsubscribe()
  const flooded = fx.line('flood end')
  await fx.control('flood')
  await flooded
  const replay = fx.owner.logs(id)
  expect(replay).toHaveLength(500)
  expect(replay).toContain('\x1b[32m§世界🌍\x1b[0m')
  expect(replay.at(-2)?.endsWith('… [truncated]')).toBe(true)
  expect(first).toEqual(['stdin:  say §世界  '])
  expect(second.at(-1)).toBe('flood end')

  const stopping = fx.line('stdin:stop')
  await fx.owner.stop(id)
  await stopping
  await child.closed
  expect(fx.owner.state(id).status).toBe('stopped')
  expect(() => fx.owner.send(id, 'say stopped')).toThrow('not running')
  expect(fx.owner.runningConfig?.(id)).toBeUndefined()
}, 20_000)

const javaModes = ['jar', 'args', 'custom'] as const

test.each(javaModes)('launches in %s mode with explicit Java and expanded settings', async mode => {
  const launch = serverSchema.shape.launch.parse({
    mode, javaPath: '{serverDir}/fake-java', executable: '{java}', cwd: '{serverDir}/run dir',
    jar: '../server file.jar', argsFile: 'server args.txt', jvmArgs: ['-Downer={serverDir}'],
    args: mode === 'jar' ? [] : ['port={port}'], env: { FIXTURE: '{java}', FIXTURE_BUN: process.execPath },
  })
  const fx = await fixture({ launch })
  const cwd = join(fx.data, 'run dir')
  const javaPath = join(fx.data, 'fake-java')
  await mkdir(cwd)
  const fakeJava = '#!/bin/sh\nexec "$FIXTURE_BUN" "$OWNHOST_DATA_DIR/fixture.ts" java "$@"\n'
  await writeFile(javaPath, fakeJava, { mode: 0o700 })
  await writeFile(join(fx.data, 'server file.jar'), '')
  await writeFile(join(cwd, 'server args.txt'), '')
  if (mode === 'args') await writeFile(join(cwd, 'eula.txt'), 'eula=false\n')
  const contract = fx.line('contract:')
  const controlReady = fx.line('control ready')
  const started = fx.start()
  await controlReady
  await control(cwd, 'ready')
  await started
  const expected = {
    jar: ['-Xmx384M', `-Downer=${fx.data}`, '-jar', join(fx.data, 'server file.jar'), 'nogui'],
    args: ['-Xmx384M', `-Downer=${fx.data}`, `@${join(cwd, 'server args.txt')}`, `port=${fx.port}`],
    custom: [`port=${fx.port}`],
  }
  expect(JSON.parse((await contract).slice('contract:'.length))).toEqual([
    cwd, fx.data, fx.port, '384', javaPath, expected[mode],
  ])
  expect(await readFile(join(cwd, 'server.properties'), 'utf8')).toContain(`server-port=${fx.port}`)
  const eula = () => readFile(join(cwd, 'eula.txt'), 'utf8')
  if (mode === 'custom') await expect(eula()).rejects.toThrow('ENOENT')
  else expect(await eula()).toBe(mode === 'jar' ? 'eula=true\n' : 'eula=false\n')
}, 20_000)

test('refuses a working directory linked outside the server data', async () => {
  const launch = serverSchema.shape.launch.parse({ mode: 'jar', cwd: 'outside', javaPath: '/unused-java' })
  const fx = await fixture({ launch })
  await symlink(fx.root, join(fx.data, 'outside'), 'dir')
  await expect(fx.start()).rejects.toThrow('Launch working directory must stay inside')
  await expect(readFile(join(fx.root, 'server.properties'))).rejects.toThrow('ENOENT')
})

test('explicit TCP readiness and cancellation of a configured retry', async () => {
  const fx = await fixture({ readiness: 'tcp', restart: { policy: 'always', maxAttempts: 3, delaySeconds: 9 } })
  const controlReady = fx.line('control ready')
  const starting = fx.start()
  await controlReady
  await fx.control('ready')
  await starting
  expect(fx.owner.state(id).players).toBeUndefined()
  const restarting = fx.state('restarting')
  await fx.control('clean')
  await restarting
  expect(fx.events).toContain('Server exited normally')
  expect(fx.events).toContain('Retry 1/3 in 9s')
  expect(fx.owner.runningConfig?.(id)?.restart.policy).toBe('always')
  await fx.owner.stop(id)
  expect(fx.owner.state(id).status).toBe('stopped')
}, 20_000)

test('on-failure retries use the configured delay, reset after healthy operation, and exhaust', async () => {
  const clock = fakeClock()
  const fx = await fixture({ restart: { policy: 'on-failure', maxAttempts: 1, delaySeconds: 2 } }, undefined, clock)
  async function readyAfter(controlReady: Promise<string>, running: Promise<unknown>) {
    await controlReady
    await fx.control('ready')
    await running
  }
  await readyAfter(fx.line('control ready'), fx.start())

  for (const healthy of [true, false]) {
    const retrying = fx.state('restarting')
    await fx.control('crash')
    await retrying
    const controlReady = fx.line('control ready')
    const running = fx.state('running')
    clock.advance(1999)
    expect(fx.owner.pid?.(id)).toBeUndefined()
    clock.advance(1)
    await readyAfter(controlReady, running)
    if (healthy) clock.advance(60_000)
  }

  const failed = fx.state('failed')
  await fx.control('crash')
  await failed
  expect(fx.owner.state(id).error).toContain('Restart retries exhausted: Server exited with code 7')
  expect(fx.events.filter(event => event === 'Retry 1/1 in 2s')).toHaveLength(2)
  await fx.owner.stop(id)
  await readyAfter(fx.line('control ready'), fx.start())
  const stopped = fx.state('stopped')
  await fx.control('clean')
  await stopped
  expect(fx.events.at(-1)).toBe('Server exited normally')
}, 20_000)

test('times out a custom process that is not ready and removes its child', async () => {
  const clock = fakeClock()
  const fx = await fixture({ startupTimeoutSeconds: 1 }, undefined, clock)
  const childReady = fx.line('child ready')
  const controlReady = fx.line('control ready')
  const starting = fx.start().catch(error => error)
  await controlReady
  await childReady
  const child = await holdChild(fx.data)
  const queried = fx.line('status queried')
  await fx.control('quiet')
  await queried
  expect(fx.owner.state(id).status).toBe('starting')
  clock.advance(1000)
  expect(String(await starting)).toContain('startup timed out')
  await child.closed
  expect(fx.owner.state(id).status).toBe('failed')
}, 20_000)

test('startup job cancellation stops the child without entering the retry policy', async () => {
  const fx = await fixture({ restart: { policy: 'always', maxAttempts: 3, delaySeconds: 1 } })
  const controller = new AbortController()
  const ready = fx.line('control ready')
  const starting = fx.owner.start(id, { signal: controller.signal, update: () => {} }).catch(error => error)
  await ready
  const stopping = fx.line('stdin:stop')
  controller.abort(new Error('Job cancelled'))
  expect(fx.owner.state(id).status).toBe('stopping')
  await stopping
  expect(String(await starting)).toContain('Job cancelled')
  expect(fx.owner.state(id).status).toBe('stopped')
  expect(fx.events.some(event => event.startsWith('Retry'))).toBe(false)
}, 20_000)

test('does not treat an occupied port as server readiness', async () => {
  const occupied = await listener()
  cleanups.push(occupied.close)
  const fx = await fixture({}, occupied.port)
  await expect(fx.start()).rejects.toThrow('already in use')
  expect(occupied.server.listening).toBe(true)
  expect(fx.owner.logs(id)).not.toContain('control ready')
})

test('SIGKILL of the runtime keeps a competing launch out and removes the isolated group', async () => {
  const fx = await fixture()
  const runtime = spawn(process.execPath, [new URL('./process-fixture-runtime.ts', import.meta.url).pathname, fx.root, String(fx.port)], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const runtimeExited = once(runtime, 'exit')
  cleanups.push(async () => { runtime.kill('SIGKILL'); await runtimeExited })
  const bus = createInterface({ input: runtime.stdout! })
  const childReady = next(bus, 'line', value => value === 'child ready')
  await next(bus, 'line', value => value === 'control ready')
  await childReady
  const child = await holdChild(fx.data)
  const runtimeReady = next(bus, 'line', value => value === 'runtime ready')
  await fx.control('ready')
  await runtimeReady
  await expect(fx.start()).rejects.toThrow('lease is held')
  const unrelated = await listener()
  cleanups.push(unrelated.close)

  runtime.kill('SIGKILL')
  await runtimeExited
  await child.closed
  const lease = join(fx.root, '.process-locks', id)
  const barrier = spawn('perl', ['-MFcntl=:flock', '-e', 'open my $lease, "<", $ARGV[0] or die $!; flock $lease, LOCK_EX or die $!;', lease])
  expect((await once(barrier, 'exit'))[0]).toBe(0)
  expect(unrelated.server.listening).toBe(true)
  const replacement = fx.line('control ready')
  const started = fx.start()
  await replacement
  await fx.control('ready')
  await started
  await fx.owner.shutdown()
  expect(fx.owner.state(id).status).toBe('stopped')
  await expect(fx.start()).rejects.toThrow('shutting down')
}, 20_000)
