import { resolve } from 'node:path'
import type { Config } from '../common'

export const pinTag = 'ownhost-pin'
export const safetyTag = 'ownhost-safety'
export const snapshotId = /^[0-9a-f]{64}$/

type Destination = Config['backupDestinations'][string]
type Line = Record<string, unknown>
export interface SnapshotRecord { id: string; time: string; paths: string[]; tags: string[] }
export interface BackupNode { path: string; type: string; size: number }

class ResticError extends Error {
  constructor(command: string, readonly code: number) {
    const why: Record<number, string> = {
      3: 'some data could not be processed', 10: 'repository not initialized',
      11: 'repository locked', 12: 'incorrect repository password',
    }
    super(`Restic ${command}: ${why[code] ?? `failed (exit ${code})`}`)
  }
}

async function credentials(file: string) {
  const contents = await Bun.file(file).text()
  const env: Record<string, string> = {}
  const keys: Record<string, string> = {
    aws_access_key_id: 'AWS_ACCESS_KEY_ID', aws_secret_access_key: 'AWS_SECRET_ACCESS_KEY',
    aws_session_token: 'AWS_SESSION_TOKEN',
  }
  let active = true
  for (const line of contents.split(/\r?\n/)) {
    const section = /^\s*\[([^\]]+)\]\s*$/.exec(line)
    if (section) active = section[1]?.trim() === 'default'
    if (!active) continue
    const pair = /^\s*(\w+)\s*=\s*(.*?)\s*$/.exec(line)
    if (pair && Object.hasOwn(keys, pair[1]!.toLowerCase())) {
      env[keys[pair[1]!.toLowerCase()]!] = pair[2]!
    }
  }
  if (!env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) throw new Error('Invalid S3 credentials file')
  return env
}

async function repository(root: string, destination: Destination) {
  if (destination.type === 'local') {
    if (!destination.path || destination.path.includes('\0')) {
      throw new Error('Local repository path is required')
    }
    return { location: resolve(root, destination.path), env: {} }
  }
  const endpoint = URL.parse(destination.endpoint ?? '')
  if (!endpoint || !['http:', 'https:'].includes(endpoint.protocol) || endpoint.username ||
      endpoint.password || endpoint.search || endpoint.hash || endpoint.href.includes('\0')) {
    throw new Error('Invalid S3 endpoint')
  }
  if (!destination.bucket || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(destination.bucket)) {
    throw new Error('Invalid S3 bucket')
  }
  if (!destination.credentialsFile) throw new Error('S3 credentials file is required')
  const env = await credentials(resolve(root, destination.credentialsFile))
  const suffix = destination.prefix ? `/${destination.prefix}` : ''
  return { location: `s3:${endpoint.href.replace(/\/$/, '')}/${destination.bucket}${suffix}`, env }
}

function decode(line: string): Line {
  try { return JSON.parse(line) as Line } catch { throw new Error('Invalid Restic output') }
}

async function lines(stream: ReadableStream<Uint8Array>, visit: (line: Line) => void) {
  const decoder = new TextDecoder()
  const reader = stream.getReader()
  let pending = ''
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      pending += decoder.decode(chunk.value, { stream: true })
      const rows = pending.split('\n')
      pending = rows.pop()!
      for (const row of rows) if (row.trim()) visit(decode(row))
    }
    pending += decoder.decode()
    if (pending.trim()) visit(decode(pending))
  } finally { reader.releaseLock() }
}

interface Options { cwd?: string; signal?: AbortSignal; stdin?: Blob }

export async function restic(root: string, destination: Destination, scope: string) {
  const repo = await repository(root, destination)
  const inherited = Object.entries(Bun.env).filter(([key]) => !/^(RESTIC_|AWS_|MINIO_)/.test(key))
  const env = Object.fromEntries(inherited)
  if (!destination.passwordFile || destination.passwordFile.includes('\0')) {
    throw new Error('Repository password file is required')
  }
  Object.assign(env, repo.env, {
    RESTIC_REPOSITORY: repo.location,
    RESTIC_PASSWORD_FILE: resolve(root, destination.passwordFile),
    RESTIC_CACHE_DIR: resolve(root, '.ownhost-backups/cache'),
    RESTIC_PROGRESS_FPS: '1',
  })

  function spawn(command: string, args: string[], options: Options) {
    options.signal?.throwIfAborted()
    const process = (() => {
      try {
        return Bun.spawn(['restic', command, ...args], {
          env, cwd: options.cwd, stdin: options.stdin ?? 'ignore', stdout: 'pipe', stderr: 'ignore',
        })
      } catch (error) {
        throw new Error('Could not launch Restic; install restic on the runtime host and check PATH', { cause: error })
      }
    })()
    const running = () => process.exitCode === null && process.signalCode === null
    let force: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      if (force || !running()) return
      // Give Restic time to release its repository lock before forcing exit.
      process.kill('SIGINT')
      force = setTimeout(() => { if (running()) process.kill('SIGKILL') }, 1000)
    }
    const cleanup = () => {
      clearTimeout(force)
      options.signal?.removeEventListener('abort', stop)
    }
    options.signal?.addEventListener('abort', stop, { once: true })
    void process.exited.then(cleanup, cleanup)
    return { process, stop }
  }

  async function run<T>(command: string, args: string[], options: Options,
    read: (stream: ReadableStream<Uint8Array>) => Promise<T>) {
    const { process, stop } = spawn(command, args, options)
    try {
      const [code, value] = await Promise.all([process.exited, read(process.stdout)])
      if (code) throw new ResticError(command, code)
      return value
    } finally {
      stop()
      await process.exited
      options.signal?.throwIfAborted()
    }
  }

  const text = (command: string, args: string[], options: Options = {}) =>
    run(command, args, options, stream => new Response(stream).text())

  async function list(signal?: AbortSignal): Promise<SnapshotRecord[]> {
    let json: string
    try { json = await text('snapshots', ['--json', '--host', scope, '--tag', scope], { signal }) } catch (error) {
      if (error instanceof ResticError && error.code === 10) return []
      throw error
    }
    const records = JSON.parse(json) as (SnapshotRecord & { hostname: string })[] | null
    return (records ?? []).filter(record => record.hostname === scope && record.tags?.includes(scope))
      .map(({ id, time, paths, tags }) => ({ id, time, paths, tags }))
  }

  return {
    list,
    async initialize(signal?: AbortSignal) {
      try { await text('cat', ['config'], { signal }) } catch (error) {
        if (!(error instanceof ResticError) || error.code !== 10) throw error
        await text('init', ['--json'], { signal })
      }
    },
    async backup(cwd: string, paths: string[], excludes: string[], safety: boolean,
      signal: AbortSignal, progress: (percent: number) => void) {
      const tags = safety ? [scope, pinTag, safetyTag].join(',') : scope
      const selection = paths.length ? ['--files-from-raw', '-'] : ['--stdin', '--stdin-filename', '.ownhost-empty-safety']
      const stdin = new Blob([paths.map(path => `${path}\0`).join('')])
      let snapshot: string | undefined
      await run('backup', ['--json', '--host', scope, '--tag', tags, ...selection,
        ...excludes.flatMap(pattern => ['--exclude', pattern])], { cwd, signal, stdin }, stream => lines(stream, item => {
        if (item.message_type === 'status' && typeof item.percent_done === 'number') progress(item.percent_done)
        if (item.message_type === 'summary' && typeof item.snapshot_id === 'string') snapshot = item.snapshot_id
      }))
      if (!snapshot || !snapshotId.test(snapshot)) throw new Error('Restic did not report a snapshot ID')
      return snapshot
    },
    async browse(snapshot: string, signal?: AbortSignal) {
      const nodes: BackupNode[] = []
      await run('ls', ['--json', snapshot], { signal }, stream => lines(stream, item => {
        if ((item.message_type ?? item.struct_type) !== 'node') return
        if (typeof item.path !== 'string' || !item.path.startsWith('/') || typeof item.type !== 'string') {
          throw new Error('Invalid snapshot manifest')
        }
        nodes.push({ path: item.path.slice(1), type: item.type, size: Number(item.size ?? 0) })
      }))
      return nodes
    },
    async pin(snapshot: string, pinned: boolean, signal?: AbortSignal) {
      let updated = snapshot
      await run('tag', ['--json', pinned ? '--add' : '--remove', pinTag, snapshot], { signal }, stream => lines(stream, item => {
        if (item.old_snapshot_id === snapshot && typeof item.new_snapshot_id === 'string') updated = item.new_snapshot_id
      }))
      return { id: updated }
    },
    async prune(retention: Config['backups']['retention'], signal?: AbortSignal) {
      await text('forget', ['--json', '--prune', '--host', scope, '--tag', scope, '--group-by', '',
        '--keep-tag', pinTag, '--keep-last', String(retention.keepLast), '--keep-daily', String(retention.keepDaily),
        '--keep-weekly', String(retention.keepWeekly), '--keep-monthly', String(retention.keepMonthly)], { signal })
    },
    async restore(snapshot: string, target: string, path: string, signal: AbortSignal) {
      const literal = path.replace(/[?*[\]\\]/g, '\\$&')
      const selection = path ? ['--include', `/${literal}`] : []
      await run('restore', ['--json', '--target', target, '--verify', ...selection, snapshot],
        { signal }, stream => stream.pipeTo(new WritableStream()))
    },
    async download(snapshot: string, path: string, file: boolean, signal: AbortSignal) {
      const { process, stop } = spawn('dump', [snapshot, `/${path}`], { signal })
      const reader = process.stdout.getReader()
      async function read() {
        const chunk = await reader.read()
        if (chunk.done) {
          const code = await process.exited
          if (code) throw new ResticError('dump', code)
        }
        return chunk
      }
      let head: Awaited<ReturnType<typeof read>> | undefined = await read()
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const chunk = head ?? await read()
          head = undefined
          if (chunk.done) controller.close()
          else controller.enqueue(chunk.value)
        },
        async cancel() { stop(); await reader.cancel(); await process.exited },
      })
      return new Response(body, { headers: {
        'Content-Type': file ? 'application/octet-stream' : 'application/x-tar',
        'Content-Disposition': `attachment; filename="${file ? 'snapshot-file' : 'snapshot.tar'}"`,
      } })
    },
  }
}

export type Restic = Awaited<ReturnType<typeof restic>>