import { createReadStream, createWriteStream, mkdirSync, type BigIntStats } from 'node:fs'
import { basename, join } from 'node:path'
import { PassThrough, Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { create, Unpack, type ReadEntry } from 'tar'
import { isStagingName, openFile, parts, safeType } from './files-path'

export function fileStream(path: string, stat: BigIntStats) {
  return createReadStream(path, { fd: openFile(path, stat) })
}

export function archiveStream(cwd: string, member: string) {
  const output = new PassThrough()
  const archive = create({
    cwd, gzip: true, portable: true, strict: true,
    filter(path, stat) {
      if (path.split('/').some(isStagingName)) return false
      try {
        parts(path)
        if (!('isFile' in stat) || !safeType(stat)) throw new Error('Unsafe file in archive source')
        return true
      } catch (error) {
        output.destroy(error as Error)
        return false
      }
    },
  }, [member])
  output.on('close', () => archive.destroy())
  archive.on('error', () => output.destroy(new Error('Could not read archive source')))
  return archive.pipe(output)
}

export async function saveStream(body: ReadableStream<Uint8Array>, path: string) {
  await pipeline(Readable.fromWeb(body as unknown as Parameters<typeof Readable.fromWeb>[0]),
    createWriteStream(path, { flags: 'wx', mode: 0o600 }))
}

export async function unpackArchive(path: string, stat: BigIntStats, stage: string) {
  const cwd = join(stage, 'contents')
  mkdirSync(cwd, { mode: 0o700 })
  const seen = new Set<string>()
  let unsafe = false
  let complete = false
  const unpack = new Unpack({
    cwd, strict: true, preserveOwner: false, maxDepth: 128,
    maxDecompressionRatio: 1100,
    filter(path, item) {
      const entry = item as ReadEntry
      try {
        const key = parts(path).join('/')
        const directory = entry.type === 'Directory'
        if (seen.has(key) || entry.linkpath || (!directory && !['File', 'OldFile'].includes(entry.type)) ||
            (!key && !directory) || !Number.isSafeInteger(entry.size) || entry.size < 0) return false
        seen.add(key)
        entry.mode = directory ? 0o700 : ((entry.mode ?? 0) & 0o100) | 0o600
        return true
      } catch {
        return false
      }
    },
  })
  unpack.on('ignoredEntry', () => { unsafe = true })
  unpack.on('eof', () => { complete = true })
  try {
    await pipeline(fileStream(path, stat), unpack)
  } catch {
    throw new Error('Invalid or unreadable tar archive')
  }
  if (unsafe || !complete) throw new Error('Unsafe or incomplete tar archive')
  return cwd
}

export function attachment(stream: Readable, path: string, directory: boolean, size?: bigint) {
  const filename = basename(path) + (directory ? '.tar.gz' : '')
  const escaped = encodeURIComponent(filename)
  const encoded = escaped.replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16)}`)
  const headers = new Headers({
    'Content-Type': directory ? 'application/gzip' : 'application/octet-stream',
    'Content-Disposition': `attachment; filename*=UTF-8''${encoded}`,
    'X-Content-Type-Options': 'nosniff',
  })
  if (size !== undefined) headers.set('Content-Length', String(size))
  return new Response(Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>, { headers })
}
