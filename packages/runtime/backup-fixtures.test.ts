import { expect, test } from 'bun:test'
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { configSchema, serverSchema, type Instance } from '../common'
import { backups } from './backups'
import { liveSaves } from './backup-live'
import { backupSchedule } from './backup-schedule'
import { recoverRestores, restoreBackup } from './backup-restore'
import type { Restic } from './backup-restic'
import type { BackupHooks } from './contracts'

async function fixture(work: (fixture: Awaited<ReturnType<typeof setup>>) => Promise<void>) {
  const data = await setup()
  try { await work(data) } finally { await rm(data.hooks.root, { recursive: true, force: true }) }
}

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'ownhost-backup-test-'))
  const config = configSchema.parse({
    eulaAccepted: true,
    backupDestinations: {
      local: { type: 'local', path: 'repo', passwordFile: 'password' },
      broken: { type: 'local', path: 'broken-repo', passwordFile: 'private-secret-unavailable' },
    },
    backups: { destinations: ['local'], exclude: ['**/ignore.bin'] },
  })
  const instances: Instance[] = ['source', 'other'].map((id, index) => ({
    id, status: 'stopped', config: serverSchema.parse({ name: id, minecraft: { port: 25600 + index } }),
  }))
  const events: string[] = []
  const commands: string[] = []
  const queued: string[] = []
  const saved = new Map<string, number>()
  const listeners = new Set<(line: string) => void>()
  const say = (line: string) => { for (const listen of listeners) listen(line) }
  const target = join(root, 'servers/source')
  const put = async (path: string, content: string) => {
    const file = join(root, path)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, content)
  }
  await put('password', 'test-only-restic-password')
  for (const { id } of instances) {
    await put(`servers/${id}/ownhost.yaml`, `name: ${id}`)
    await put(`servers/${id}/data/server.jar`, 'fixture launcher, not executable')
    await put(`servers/${id}/data/server.properties`, 'level-name=custom world\n')
    await put(`servers/${id}/data/custom world/region/a.mca`, `world bytes for ${id}`)
    await put(`servers/${id}/data/custom world/DIM-1/region/b.mca`, `dimension bytes for ${id}`)
    await put(`servers/${id}/data/custom world/ignore.bin`, 'excluded')
    await put(`servers/${id}/data/logs/latest.log`, 'unrelated')
    await put(`servers/${id}/data/mods/mod.jar`, 'fixture mod')
  }
  const source = instances[0]!
  let answerEnable = true
  const hooks: BackupHooks = {
    root, config: () => config, servers: () => instances,
    event: (_level, message) => events.push(message), change() {}, log() {},
    lastSchedule: id => saved.get(id), setLastSchedule: (id, at) => { saved.set(id, at) },
    enqueue: id => queued.push(id),
    async clone(id, newId, template, prepare) {
      expect(id).toBe('source')
      const staged = await mkdtemp(join(root, 'servers/.clone-fixture-'))
      await cp(join(root, 'servers', template ?? id), staged, { recursive: true })
      await writeFile(join(staged, 'ownhost.yaml'), `name: ${newId}\nport: 25999`)
      await prepare?.(staged)
      await rename(staged, join(root, 'servers', newId))
    },
    processes: {
      state: id => ({ status: instances.find(instance => instance.id === id)!.status }),
      async start() { throw new Error('Backup must not launch a process') },
      async stop() { throw new Error('Backup must not stop a process') },
      async shutdown() {},
      logs: () => [],
      subscribe: (_id, listen) => { listeners.add(listen); return () => { listeners.delete(listen) } },
      send: (_id, command) => {
        commands.push(command)
        if (command === 'save-on' && answerEnable) say('[23:00:00] [Server thread/INFO]: Automatic saving is now enabled')
      },
    },
  }
  return { hooks, config, source, target, events, commands, queued, saved, say, setEnable(yes: boolean) { answerEnable = yes } }
}

test('live saves wait for flush, resume on transfer failure and cancellation, and recover an interrupted marker', async () => {
  await fixture(async ({ hooks, source, commands, events, say }) => {
    source.status = 'running'
    const live = liveSaves(hooks, hooks.root)
    const controller = new AbortController()
    let transferred = false
    const backup = live.run('source', 300, controller.signal, async () => {
      transferred = true
      throw new Error('transfer failed')
    })
    expect(commands).toEqual(['save-off', 'save-all flush'])
    say('[23:00:00] [Server thread/INFO]: <Player> Saved the game')
    await Promise.resolve()
    expect(transferred).toBe(false)
    say('[23:00:00] [Server thread/INFO]: Saved the game')
    await expect(backup).rejects.toThrow('transfer failed')
    expect(transferred).toBe(true)
    expect(commands.at(-1)).toBe('save-on')
    const cancelled = live.run('source', 300, controller.signal, async () => { throw new Error('unexpected transfer') })
    controller.abort(new Error('cancelled before flush'))
    await expect(cancelled).rejects.toThrow('cancelled before flush')
    expect(commands.filter(command => command === 'save-on')).toHaveLength(2)
    await writeFile(join(hooks.root, 'saves-paused-source'), '')
    await live.recover('source')
    expect(events).toContain('Recovered Minecraft saves after interrupted backup')
    expect(existsSync(join(hooks.root, 'saves-paused-source'))).toBe(false)
  })
})

test('flush and save-on deadlines preserve recovery marker and surface failure', async () => {
  await fixture(async ({ hooks, source, events, setEnable, commands }) => {
    source.status = 'running'
    setEnable(false)
    const expire: (() => void)[] = []
    const live = liveSaves(hooks, hooks.root, (_seconds, message) => {
      const controller = new AbortController()
      expire.push(() => controller.abort(new Error(message)))
      return { signal: controller.signal, clear() {} }
    })
    const job = live.run('source', 1, new AbortController().signal, async () => { throw new Error('unexpected transfer') })
    expire[0]!()
    await Promise.resolve()
    expect(commands.at(-1)).toBe('save-on')
    expire[1]!()
    await expect(job).rejects.toThrow('save suspension timed out')
    expect(events.join(' ')).toContain('recovery pending')
    expect(existsSync(join(hooks.root, 'saves-paused-source'))).toBe(true)
  })
})

test('live disconnect before transfer still attempts save-on', async () => {
  await fixture(async ({ hooks, source, commands, say }) => {
    source.status = 'running'
    const live = liveSaves(hooks, hooks.root)
    const run = live.run('source', 300, new AbortController().signal, async () => {
      throw new Error('unexpected transfer')
    })
    source.status = 'restarting'
    say('[23:00:00] [Server thread/INFO]: Saved the game')
    await expect(run).rejects.toThrow('Minecraft disconnected')
    expect(commands).toEqual(['save-off', 'save-all flush', 'save-on'])
  })
})

test('cron catches up once per server, honors overrides, and persists the cursor', async () => {
  await fixture(async ({ hooks, config, source, queued, saved, commands }) => {
    config.backups.schedule = '*/5 * * * *'
    source.config.backups.schedule = '*/2 * * * *'
    const baseline = Date.UTC(2025, 0, 1, 12)
    const minutes = (count: number) => baseline + count * 60_000
    saved.set('source', baseline)
    saved.set('other', baseline)
    const schedule = backupSchedule(hooks)
    schedule.tick(minutes(13))
    schedule.tick(minutes(13))
    expect(queued).toEqual(['source', 'other'])
    expect(schedule.next()).toEqual({ source: minutes(14), other: minutes(15) })
    expect(saved.get('source')).toBe(minutes(13))
    source.config.backups.schedule = null
    schedule.tick(minutes(15))
    expect(schedule.next()).toEqual({ other: minutes(20) })
    expect(queued).toEqual(['source', 'other', 'other'])
    expect(commands).toEqual([])
  })
})

test('in-place restore safety snapshot failure and cancellation leave target unchanged', async () => {
  await fixture(async ({ hooks, target }) => {
    const inputs = { id: 'source', target, snapshot: 'fixture', path: 'data/custom world/region/a.mca' }
    const controller = new AbortController()
    const mock: Pick<Restic, 'browse' | 'restore' | 'backup'> = {
      browse: async () => [{ path: inputs.path, type: 'file', size: 8 }],
      restore: async (_snapshot: string, staged: string) => {
        const file = join(staged, inputs.path)
        await mkdir(dirname(file), { recursive: true })
        await writeFile(file, 'restored')
      },
      backup: async (_target: string, paths: string[]) => {
        expect(paths).toEqual([inputs.path])
        throw new Error('safety snapshot failed')
      },
    }
    const progress = { signal: controller.signal, update() {} }
    await expect(restoreBackup(hooks, mock, inputs, progress)).rejects.toThrow('safety snapshot failed')
    expect(await readFile(join(target, inputs.path), 'utf8')).toBe('world bytes for source')
    mock.backup = async () => { controller.abort(new Error('restore cancelled')); return 'never published' }
    await expect(restoreBackup(hooks, mock, inputs, progress)).rejects.toThrow('restore cancelled')
    expect(await readFile(join(target, inputs.path), 'utf8')).toBe('world bytes for source')
  })
})

test('runtime startup recovers the original directory after an interrupted restore commit', async () => {
  await fixture(async ({ hooks, target, events }) => {
    const stage = join(hooks.root, 'servers/.ownhost-backup-restore-source')
    await mkdir(stage)
    await rename(target, join(stage, 'previous'))
    recoverRestores(hooks)
    expect(await readFile(join(target, 'ownhost.yaml'), 'utf8')).toBe('name: source')
    expect(existsSync(stage)).toBe(false)
    expect(events).toContain('Recovered server directory after interrupted restore')
  })
})

test('S3 prefixes are optional relative paths, not URLs or traversal', () => {
  const parse = (prefix?: string, type = 's3') => configSchema.safeParse({
    eulaAccepted: true, backupDestinations: { cloud: { type, prefix, passwordFile: 'password' } },
  }).success
  expect(parse()).toBe(true)
  expect(parse('minecraft/home-1.2')).toBe(true)
  expect(parse('home', 'local')).toBe(false)
  for (const invalid of ['', '/home', 'home/', 'a//b', '..', 'a/../b', 'a/./b', 'a%2fb', 'a?b', 'a#b', 'a\\b']) {
    expect(parse(invalid)).toBe(false)
  }
})

async function readyS3(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let output = ''
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) throw new Error(`S3 fixture failed to start: ${output}`)
      output += decoder.decode(next.value, { stream: true })
      const endpoint = /Starting s3 server on \[(http:\/\/127\.0\.0\.1:\d+\/)]/.exec(output)
      if (endpoint) return endpoint[1]!
    }
  } finally { reader.releaseLock() }
}

test('real Restic uses local and S3 destinations, reports partial failure, downloads, restores and clones', async () => {
  await fixture(async ({ hooks, config, source, target, events, commands }) => {
    const root = join(hooks.root, 's3')
    await mkdir(join(root, 'backup-bucket'), { recursive: true })
    const s3 = Bun.spawn(['rclone', 'serve', 's3', '--config', '/dev/null', '--addr', '127.0.0.1:0',
      '--auth-key', 'fixturekey,fixturesecret', root], { stdout: 'ignore', stderr: 'pipe' })
    const service = backups(hooks)
    const id = 'source'
    const destination = 'local'
    const args = { id, destination }
    const region = 'data/custom world/region/a.mca'
    try {
      const preview = await service.call('backups.preview', { id })
      expect(preview).toMatchObject({ include: ['data/custom world', 'data/mods', 'data/server.properties'] })
      config.backupDestinations.remote = {
        type: 's3', endpoint: await readyS3(s3.stderr), bucket: 'backup-bucket', prefix: 'minecraft/home',
        passwordFile: 'password', credentialsFile: 'aws.ini',
      }
      await writeFile(join(hooks.root, 'aws.ini'), '[default]\naws_access_key_id=fixturekey\naws_secret_access_key=fixturesecret\n')
      source.config.backups.destinations = ['local', 'remote', 'broken']
      await expect(service.call('backups.create', { id })).rejects.toThrow('Completed: local, remote. Backup to broken')
      expect(existsSync(join(root, 'backup-bucket/minecraft/home/config'))).toBe(true)
      expect(existsSync(join(root, 'backup-bucket/config'))).toBe(false)
      const remote = await service.call('backups.list', { id, destination: 'remote' }) as { id: string }[]
      expect(remote).toMatchObject([{ destination: 'remote' }])
      const remoteFile = await service.download({ id, destination: 'remote', snapshot: remote[0]!.id, path: region })
      expect(await remoteFile.text()).toBe('world bytes for source')
      expect(events.join(' ')).not.toContain('private-secret-unavailable')
      expect(commands).toEqual([])
      const snapshots = await service.call('backups.list', args) as { id: string }[]
      expect(snapshots).toHaveLength(1)
      const snapshot = snapshots[0]!.id
      const selected = { ...args, snapshot }
      const manifest = await service.call('backups.browse', selected) as { path: string }[]
      expect(manifest.map(node => node.path)).toContain('data/custom world/DIM-1/region/b.mca')
      expect(manifest.some(node => /ignore\.bin|logs\/|server\.jar/.test(node.path))).toBe(false)
      await expect(service.call('backups.browse', { ...selected, id: 'other' })).rejects.toThrow('Snapshot not found')
      expect(await (await service.download({ ...selected, path: region })).text()).toBe('world bytes for source')
      const archive = await service.download({ ...selected, path: 'data/custom world' })
      expect(archive.headers.get('Content-Type')).toBe('application/x-tar')
      expect(await archive.text()).toContain('world bytes for source')
      await writeFile(join(target, region), 'new live bytes')
      await writeFile(join(target, 'data/custom world/region/unrelated.mca'), 'unrelated region')
      await expect(service.call('backups.restore', selected)).rejects.toThrow('explicit confirmation')
      source.status = 'running'
      await expect(service.call('backups.restore', { ...selected, yes: true })).rejects.toThrow('Stop the server')
      source.status = 'stopped'
      const restored = await service.call('backups.restore', { ...selected, yes: true, path: region }) as { safety: string }
      expect(await readFile(join(target, region), 'utf8')).toBe('world bytes for source')
      expect(await readFile(join(target, 'data/custom world/region/unrelated.mca'), 'utf8')).toBe('unrelated region')
      expect(await (await service.download({ ...selected, snapshot: restored.safety, path: region })).text()).toBe('new live bytes')
      await writeFile(join(target, region), 'still source')
      await service.call('backups.restore', { ...selected, yes: true, newId: 'clone', template: 'other' })
      expect(await readFile(join(hooks.root, 'servers/clone', region), 'utf8')).toBe('world bytes for source')
      expect(await readFile(join(hooks.root, 'servers/clone/ownhost.yaml'), 'utf8')).toContain('port: 25999')
      expect(await readFile(join(target, region), 'utf8')).toBe('still source')
    } finally {
      service.stop()
      if (s3.exitCode === null && s3.signalCode === null) s3.kill('SIGKILL')
      await s3.exited
    }
  })
}, 90_000)

test('Restic retention keeps the union of last, UTC fixture periods and pins without touching another server', async () => {
  await fixture(async ({ hooks, source }) => {
    const service = backups(hooks)
    try {
      const namespace = await readFile(join(hooks.root, '.ownhost-backups/namespace'), 'utf8')
      source.config.backups.retention = { keepLast: 2, keepDaily: 2, keepWeekly: 2, keepMonthly: 2 }
      const seed = async (args: string[], id = 'source') => {
        const process = Bun.spawn(['restic', ...args], {
          cwd: join(hooks.root, 'servers', id), stdout: 'pipe', stderr: 'pipe',
          env: {
            PATH: Bun.env.PATH, TZ: 'UTC', RESTIC_REPOSITORY: join(hooks.root, 'repo'),
            RESTIC_PASSWORD_FILE: join(hooks.root, 'password'), RESTIC_CACHE_DIR: join(hooks.root, 'seed-cache'),
          },
        })
        const [stdout, stderr, exit] = await Promise.all([
          new Response(process.stdout).text(), new Response(process.stderr).text(), process.exited,
        ])
        if (exit) throw new Error(stderr)
        return stdout
      }
      await seed(['init'])
      const dated = async (time: string, id = 'source') => {
        const scope = `ownhost:${namespace}:${id}`
        const json = await seed(['backup', '--json', '--host', scope, '--tag', scope,
          '--time', time, '--', 'data/custom world'], id)
        return (JSON.parse(json.trim().split('\n').at(-1)!) as { snapshot_id: string }).snapshot_id
      }
      const pinned = await dated('2025-03-15 12:00:00')
      const monthly = await dated('2025-03-29 12:00:00')
      await dated('2025-04-01 12:00:00')
      const weekly = await dated('2025-04-05 12:00:00')
      const daily = await dated('2025-04-07 12:00:00')
      const recent = await dated('2025-04-08 12:00:00')
      const latest = await dated('2025-04-08 13:00:00')
      const other = await dated('2025-03-01 12:00:00', 'other')
      const args = { id: 'source', destination: 'local' }
      const marked = await service.call('backups.pin', { ...args, snapshot: pinned }) as { id: string }
      const ids = async (id: string) => (await service.call('backups.list', { ...args, id }) as { id: string }[])
        .map(record => record.id)
      await service.call('backups.prune', args)
      expect(await ids('source')).toEqual([latest, recent, daily, weekly, monthly, marked.id])
      expect(await ids('other')).toEqual([other])
      await service.call('backups.unpin', { ...args, snapshot: marked.id })
      await service.call('backups.prune', args)
      expect(await ids('source')).toEqual([latest, recent, daily, weekly, monthly])
    } finally { service.stop() }
  })
}, 90_000)
