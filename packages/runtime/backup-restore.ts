import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { cp, mkdir, readdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { id as idSchema } from '../common'
import type { BackupNode, Restic } from './backup-restic'
import type { BackupHooks, Progress } from './contracts'

const stagePrefix = '.ownhost-backup-restore-'
const clonePrefix = '.ownhost-backup-clone-'

export function backupPath(value: unknown) {
  if (typeof value !== 'string' || !value.isWellFormed() || /[\\\p{Cc}]/u.test(value) ||
      (value !== '' && value.split('/').some(part => !part || part === '.' || part === '..' ||
        part.startsWith('.ownhost-') || /^[a-z]:/i.test(part)))) {
    throw new Error('Expected a safe server-relative backup path')
  }
  return value
}

function stateAllowsRestore(hooks: BackupHooks, id: string) {
  const { status } = hooks.processes.state(id)
  if (status !== 'stopped' && status !== 'failed') {
    throw new Error('Stop the server before restoring in place')
  }
}

function included(path: string, selected: string) {
  return !selected || path === selected || path.startsWith(`${selected}/`)
}

function managed(path: string) {
  return path === 'ownhost.yaml' || path === 'data/eula.txt'
}

function checkManifest(nodes: BackupNode[], path: string, clone: boolean) {
  const selection = nodes.filter(node => included(node.path, path))
  for (const node of selection) backupPath(node.path)
  if (!selection.some(node => !managed(node.path) && (!clone || included(node.path, 'data')))) {
    throw new Error('No restorable content at the selected snapshot path')
  }
  if (selection.some(({ type }) => type !== 'dir' && type !== 'file')) {
    throw new Error('Snapshot selection includes links or special files; select regular files or directories')
  }
}

async function overlay(source: string, destination: string, clone: boolean, signal: AbortSignal) {
  const overwritten: string[] = []
  async function merge(path: string) {
    signal.throwIfAborted()
    if (managed(path) || (clone && !included(path, 'data'))) return
    const from = join(source, path)
    const to = join(destination, path)
    const entry = lstatSync(from)
    const current = lstatSync(to, { throwIfNoEntry: false })
    if (entry.isDirectory()) {
      if (current && !current.isDirectory()) {
        throw new Error('Restore would replace a non-directory with a directory')
      }
      if (!current) await mkdir(to)
      for (const name of await readdir(from)) await merge(`${path}/${name}`)
      return
    }
    if (!entry.isFile() || (current && !current.isFile())) {
      throw new Error('Restore would replace a link, special file or directory')
    }
    if (current) {
      overwritten.push(path)
      // Unlink before copying so no alias of the destination inode can be changed.
      await rm(to)
    }
    await cp(from, to, { preserveTimestamps: true })
  }
  for (const name of await readdir(source)) await merge(name)
  return overwritten
}

export function recoverRestores(hooks: Pick<BackupHooks, 'root' | 'event'>) {
  const servers = join(hooks.root, 'servers')
  if (!lstatSync(servers, { throwIfNoEntry: false })?.isDirectory()) return
  for (const dir of readdirSync(servers, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue
    if (dir.name.startsWith(clonePrefix)) {
      rmSync(join(servers, dir.name), { recursive: true, force: true })
      continue
    }
    if (!dir.name.startsWith(stagePrefix)) continue
    const id = dir.name.slice(stagePrefix.length)
    if (!idSchema.safeParse(id).success) continue
    const stage = join(servers, dir.name)
    const previous = join(stage, 'previous')
    const target = join(servers, id)
    if (!existsSync(target) && lstatSync(previous, { throwIfNoEntry: false })?.isDirectory()) {
      renameSync(previous, target)
      hooks.event('warn', 'Recovered server directory after interrupted restore', id)
    }
    rmSync(stage, { recursive: true, force: true })
  }
}

interface RestoreRequest {
  id: string
  target: string
  snapshot: string
  path: string
  newId?: string
  template?: string
}

export async function restoreBackup(hooks: BackupHooks, repo: Pick<Restic, 'browse' | 'restore' | 'backup'>,
  request: RestoreRequest, progress: Progress) {
  const { id, target, snapshot, path, newId, template } = request
  const { signal } = progress
  if (!newId) stateAllowsRestore(hooks, id)
  const selection = newId && !path ? 'data' : path
  checkManifest(await repo.browse(snapshot, signal), selection, Boolean(newId))
  signal.throwIfAborted()
  const parent = dirname(target)
  const stage = newId ? mkdtempSync(join(parent, clonePrefix)) : join(parent, `${stagePrefix}${id}`)
  if (!newId) mkdirSync(stage, { mode: 0o700 })
  const images = join(stage, 'images')
  const previous = join(stage, 'previous')
  let leaveRecovery = false
  try {
    mkdirSync(images, { mode: 0o700 })
    progress.update(10, 'Reading and verifying snapshot in staging')
    await repo.restore(snapshot, images, selection, signal)
    signal.throwIfAborted()
    if (newId) {
      await hooks.clone(id, newId, template, async staged => {
        await overlay(images, staged, true, signal)
        signal.throwIfAborted()
      })
      return { id: newId, snapshot }
    }

    // shortcut: a full directory copy preserves unrelated paths and allows a rename commit, use copy-on-write staging for large installations.
    const replacement = join(stage, 'replacement')
    await cp(target, replacement, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true })
    const affected = await overlay(images, replacement, false, signal)
    progress.update(50, 'Taking pinned pre-restore safety snapshot')
    stateAllowsRestore(hooks, id)
    const safety = await repo.backup(target, affected, [], true, signal,
      fraction => progress.update(50 + fraction * 40, 'Taking pinned pre-restore safety snapshot'))
    signal.throwIfAborted()
    stateAllowsRestore(hooks, id)
    renameSync(target, previous)
    try { renameSync(replacement, target) } catch (error) {
      try { renameSync(previous, target) } catch {
        leaveRecovery = true
        hooks.event('error', 'Restore commit interrupted; original files kept in backup recovery staging', id)
      }
      throw error
    }
    return { id, snapshot, safety }
  } finally {
    if (!leaveRecovery) {
      try { rmSync(stage, { recursive: true, force: true }) } catch {
        hooks.event('warn', 'Could not clean backup restore staging', id)
      }
    }
  }
}