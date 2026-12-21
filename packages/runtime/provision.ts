import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { id, javaMajor, launchSchema, type Launch, type Software } from '../common'
import { atomicYaml, type catalog } from './config'
import type { Progress, Processes } from './contracts'
import { parts, requireDirectory, resolveEntry } from './files-path'
import { installPack } from './modrinth'
import { installSoftware } from './software'
import { needsJava } from './process-launch'

type Catalog = ReturnType<typeof catalog>

function managedMajor(launch: Launch) {
  if (launch.javaPath || !needsJava(launch)) return
  return launch.java === 'auto' ? javaMajor(launch.minecraftVersion) : launch.java
}

export function javaUsers(registry: Catalog, manager: Processes, runningOnly = false) {
  const users = new Map<number, Set<string>>()
  function add(key: string, launch?: Launch) {
    if (!launch) return
    const major = managedMajor(launch)
    if (major === undefined) return
    if (!users.has(major)) users.set(major, new Set())
    users.get(major)!.add(key)
  }
  for (const [key, server] of registry.servers) {
    if (!runningOnly) add(key, server.launch)
    add(key, manager.runningConfig?.(key)?.launch)
  }
  if (!runningOnly)
    for (const key of registry.templates()) add(`template:${key}`, registry.template(key).launch)
  return users
}

const prefix = '.ownhost-install-'

// A crash between the two publishes must never leave the old launcher pointing at new files.
export function recoverInstalls(root: string) {
  for (const group of ['servers', 'templates']) {
    const base = join(root, group)
    requireDirectory(base)
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith(prefix)) continue
      const key = id.parse(entry.name.slice(prefix.length))
      const stage = join(base, entry.name)
      const target = join(base, key)
      const old = join(stage, 'previous')
      const data = join(target, 'data')
      const pending = join(stage, 'pending.yaml')
      if (existsSync(old)) {
        requireDirectory(target)
        if (!existsSync(data)) renameSync(old, data)
        else if (!existsSync(join(stage, 'next')) && existsSync(pending)) {
          renameSync(pending, join(target, group === 'servers' ? 'ownhost.yaml' : 'template.yaml'))
        }
      }
      rmSync(stage, { force: true, recursive: true })
    }
  }
}

function checkEmpty(data: string, template: boolean) {
  requireDirectory(data)
  for (const name of readdirSync(data)) {
    if (template || name !== 'eula.txt' || !lstatSync(join(data, name)).isFile())
      throw Error('Installation requires an empty data directory. Use a new server or template.')
  }
}

export async function provision(
  root: string,
  registry: Catalog,
  key: string,
  template: boolean,
  software: Software,
  progress: Progress,
) {
  const current = template ? registry.template(key) : registry.get(key)
  const base = join(root, template ? 'templates' : 'servers')
  const target = join(base, key)
  requireDirectory(target)
  const data = join(target, 'data')
  checkEmpty(data, template)
  if (software.file) {
    const file = resolveEntry(target, parts(software.file))
    if (!file.stat?.isFile() || !file.path.toLowerCase().endsWith('.mrpack')) {
      throw Error('Expected a regular .mrpack file')
    }
    software = { ...software, file: file.path }
  }
  const stage = join(base, prefix + key)
  const next = join(stage, 'next')
  const old = join(stage, 'previous')
  const pending = join(stage, 'pending.yaml')
  mkdirSync(stage, { mode: 0o700 })
  let recovery = false
  try {
    mkdirSync(next)
    const install = software.type === 'modrinth' ? installPack : installSoftware
    const launch = await install(root, next, software, current.launch, progress)
    const candidate = { ...current, launch: launchSchema.parse(launch) }
    if (!template) {
      rmSync(join(next, 'eula.txt'), { force: true })
      writeFileSync(join(next, 'eula.txt'), 'eula=true\n', { flag: 'wx' })
    }
    progress.signal.throwIfAborted()
    checkEmpty(data, template)
    atomicYaml(pending, candidate)
    renameSync(data, old)
    recovery = true
    try {
      renameSync(next, data)
      renameSync(pending, join(target, template ? 'template.yaml' : 'ownhost.yaml'))
    } catch (error) {
      if (!existsSync(next)) renameSync(data, next)
      renameSync(old, data)
      recovery = false
      throw error
    }
    recovery = false
    if (!template) registry.servers.set(key, { ...registry.get(key), launch: candidate.launch })
    return candidate.launch
  } finally {
    if (!recovery) await rm(stage, { recursive: true, force: true })
  }
}
