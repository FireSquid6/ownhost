import { describe, expect, test } from 'bun:test'
import { configSchema, label, serverSchema } from '../common/index.ts'
import type { Job, Snapshot } from '../common/index.ts'
import {
  addSample,
  attentionJobs,
  chartPaths,
  historyLength,
  isUnauthorized,
  lifecycle,
  maintenanceBusy,
  parseObject,
  publicJoinAddress,
  sampledEvery,
  worldLabel,
} from './model.ts'

const host: Snapshot['host'] = {
  name: 'fixture',
  uptime: 300,
  cpu: 24,
  memoryMB: 4096,
  totalMemoryMB: 8192,
  diskGB: -1,
  totalDiskGB: 0,
  proxy: 'disabled',
}

describe('telemetry samples', () => {
  test('bounds history and deduplicates burst updates', () => {
    const start = 1_000_000
    const first = addSample([], host, start)
    expect(addSample(first, host, start)).toBe(first)
    expect(addSample(first, host, start + 9)).toBe(first)
    const later = addSample(first, host, start + historyLength + 1)
    expect(later).toEqual([{ time: start + historyLength + 1, cpu: 24, memory: 50, disk: undefined }])
  })
  test('shows missing samples and suspension as gaps rather than zeros', () => {
    const points = [
      { time: 0, cpu: 10 },
      { time: sampledEvery },
      { time: sampledEvery * 2, cpu: 20 },
      { time: sampledEvery * 8, cpu: 0 },
    ]
    expect(chartPaths(points, 'cpu').map((segment) => segment.length)).toEqual([1, 1, 1])
    expect(chartPaths(points, 'cpu').at(-1)).toEqual(['400.00,70.00'])
    expect(chartPaths(points, 'disk')).toEqual([])
  })
})

test('configuration editor accepts YAML mappings but refuses arrays and aliases', () => {
  expect(parseObject('minecraft:\n  port: 25565')).toEqual({ minecraft: { port: 25565 } })
  expect(() => parseObject('- abc')).toThrow('mapping')
  expect(() => parseObject('a: &a x\nb: *a')).toThrow()
})

test('transition buttons do not offer conflicting actions and session errors use status', () => {
  expect(lifecycle('starting')).toEqual(['stop'])
  expect(lifecycle('stopping')).toEqual([])
  expect(lifecycle('running')).toEqual(['stop', 'restart'])
  expect(isUnauthorized(Object.assign(Error('Expired'), { status: 401 }))).toBe(true)
  expect(isUnauthorized(Object.assign(Error('Unauthorized path'), { status: 400 }))).toBe(false)
})

test('attention follows the latest attempt and does not flag deliberately stopped servers', () => {
  const config = serverSchema.parse({ name: 'World', minecraft: { port: 25565 } })
  const server = { id: 'world', config, status: 'stopped' } as const
  const start: Job = {
    id: 'start',
    server: 'world',
    action: 'servers.start',
    state: 'failed',
    message: 'Failed',
    progress: 0,
    createdAt: 1,
  }
  const backup: Job = { ...start, id: 'backup', action: 'backups.create', createdAt: 2 }
  const stop: Job = { ...start, id: 'stop', action: 'servers.stop', state: 'succeeded', createdAt: 3 }
  expect(attentionJobs({ jobs: [start, backup], servers: [server] })).toEqual([start, backup])
  expect(attentionJobs({ jobs: [start, stop, backup], servers: [server] })).toEqual([backup])
  expect(attentionJobs({ jobs: [start], servers: [{ ...server, status: 'running' }] })).toEqual([])
  expect(attentionJobs({ jobs: [backup], servers: [] })).toEqual([])
  expect(
    attentionJobs({ jobs: [backup, { ...backup, state: 'succeeded', createdAt: 3 }], servers: [server] }),
  ).toEqual([])
})

test('hosted join addresses replace, not supplement, BYO hostnames', () => {
  const config = configSchema.parse({ eulaAccepted: true, domain: 'byo.test', proxy: { minecraftPort: 25570 } })
  const server = { id: 'local', status: 'running', config: serverSchema.parse({
    name: 'My World', minecraft: { port: 25566, hostname: 'original' },
  }) } as const
  const hosted = { status: 'linked', plan: 'paid', routes: [
    { hostname: 'other.ownhost.dev', kind: 'paid', serverId: 'other' },
    { hostname: 'reserved.free.ownhost.dev', kind: 'free', serverId: 'local' },
    { hostname: 'world.owner.ownhost.dev', kind: 'paid', serverId: 'local' },
  ] } satisfies Snapshot['hosted']
  expect(publicJoinAddress({ config }, server)).toBe('original.byo.test:25570')
  expect(publicJoinAddress({ config, hosted: { status: 'waiting', code: 'xyz' } }, server)).toBeUndefined()
  expect(publicJoinAddress({ config, hosted }, server)).toBe('world.owner.ownhost.dev')
  expect(publicJoinAddress({ config, hosted: { ...hosted, routes: hosted.routes.slice(0, 1) } }, server)).toBeUndefined()
  expect(worldLabel('  My World!  ')).toBe('my-world')
  expect(label.safeParse(worldLabel('x'.repeat(62) + ' more')).success).toBe(true)
})

test('Java and cache maintenance waits for provisioning and lifecycle transitions, not backup jobs', () => {
  const job: Job = {
    id: 'job',
    action: 'java.install',
    state: 'queued',
    progress: 0,
    message: '',
    createdAt: 0,
  }
  expect(maintenanceBusy({ jobs: [job], servers: [] })).toBe(true)
  expect(maintenanceBusy({ jobs: [{ ...job, state: 'failed' }], servers: [] })).toBe(false)
  expect(maintenanceBusy({ jobs: [{ ...job, action: 'backups.create' }], servers: [] })).toBe(false)
  const config = serverSchema.parse({ name: 'Fixture', minecraft: { port: 25565 } })
  expect(maintenanceBusy({ jobs: [], servers: [{ id: 'fixture', status: 'stopping', config }] })).toBe(true)
})
