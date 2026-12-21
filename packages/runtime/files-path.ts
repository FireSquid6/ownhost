import {
  constants, fstatSync, lstatSync, mkdtempSync, openSync, closeSync, readSync,
  readdirSync, renameSync, type BigIntStats,
} from 'node:fs'
import { rm } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import type { Args, ServerConfig } from '../common'
import { launchDirectory } from './process-launch'

export function gamePath(root: string, config?: ServerConfig) {
  if (!config || config.launch.cwd === '.') return ['data']
  const cwd = launchDirectory(join(root, 'data'), config)
  return parts(relative(root, cwd).split(sep).join('/'))
}

const stagingPrefix = '.ownhost-transfer-'
export const isStagingName = (name: string) => name.toLowerCase().startsWith(stagingPrefix)
export const maxMetadataBytes = 4 * 1024 * 1024

export function text(args: Args, key: string): string {
  const value = args[key]
  if (typeof value !== 'string') throw new Error(`${key} must be a string`)
  return value
}

export function parts(path: string): string[] {
  if (/^[\/]|[\\\p{Cc}]/u.test(path) || !path.isWellFormed()) throw new Error('Invalid relative path')
  const segments = path.split('/').filter(segment => segment && segment !== '.')
  if (segments.some(segment => segment === '..' || isStagingName(segment) || /^[a-z]:/i.test(segment))) {
    throw new Error('Invalid relative path')
  }
  return segments
}

export function safeType(stat: { isDirectory(): boolean; isFile(): boolean; nlink: number | bigint }) {
  return stat.isDirectory() || (stat.isFile() && Number(stat.nlink) === 1)
}

export function statAt(path: string): BigIntStats | undefined {
  const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false })
  if (stat && !safeType(stat)) throw new Error('Links and special files are not supported')
  return stat
}

export function requireDirectory(path: string) {
  if (!statAt(path)?.isDirectory()) throw new Error('Directory not found')
}

export function resolveEntry(root: string, segments: string[]) {
  let path = root
  for (const segment of segments) {
    requireDirectory(path)
    path = join(path, segment)
  }
  return { path, stat: statAt(path) }
}

export function children(path: string) {
  return readdirSync(path).filter(name => !isStagingName(name)).sort()
}

export function sameVersion(before: BigIntStats | undefined, after: BigIntStats | undefined) {
  if (!before || !after) return before === after
  return before.dev === after.dev && before.ino === after.ino && before.size === after.size &&
    before.ctimeNs === after.ctimeNs && before.mtimeNs === after.mtimeNs
}

export function unchanged(before: BigIntStats | undefined, after: BigIntStats | undefined) {
  if (!sameVersion(before, after)) throw new Error('File changed on disk; reload and try again')
}

export function openFile(path: string, expected: BigIntStats) {
  if (!expected.isFile()) throw new Error('Expected a regular file')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const current = fstatSync(fd, { bigint: true })
    if (!safeType(current)) throw new Error('Expected a regular file')
    unchanged(expected, current)
    return fd
  } catch (error) {
    closeSync(fd)
    throw error
  }
}

export function readSmall(path: string, stat: BigIntStats): Buffer {
  const fd = openFile(path, stat)
  try {
    if (stat.size > maxMetadataBytes) throw new Error('Configuration file is too large')
    const bytes = Buffer.alloc(Number(stat.size))
    let offset = 0
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null)
      if (!count) throw new Error('File changed on disk; reload and try again')
      offset += count
    }
    unchanged(stat, fstatSync(fd, { bigint: true }))
    return bytes
  } finally {
    closeSync(fd)
  }
}

export async function staged<T>(root: string, work: (stage: string) => Promise<T>): Promise<T> {
  const stage = mkdtempSync(join(root, stagingPrefix))
  try {
    return await work(stage)
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

export function replaceFile(source: string, root: string, segments: string[], expected?: BigIntStats) {
  const target = resolveEntry(root, segments)
  unchanged(expected, target.stat)
  if (target.stat && !target.stat.isFile()) throw new Error('Destination is not a regular file')
  requireDirectory(dirname(target.path))
  renameSync(source, target.path)
}

export function safeError(error: unknown): Error {
  if (error instanceof Error) {
    if (!('code' in error)) return error
    switch (error.code) {
      case 'ENOENT': return new Error('File or directory not found')
      case 'EEXIST': case 'ENOTEMPTY': return new Error('Destination already exists')
      case 'EACCES': case 'EPERM': return new Error('File access denied')
      case 'ENOSPC': case 'EDQUOT': return new Error('Not enough disk space')
      case 'EXDEV': return new Error('Operation crosses filesystem boundaries')
    }
  }
  return new Error('File operation failed')
}
