import { constants, createReadStream, renameSync } from 'node:fs'
import { access, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, posix, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Unpack, type ReadEntry } from 'tar'
import { z } from 'zod'
import { javaMajor, javaVersion, type JavaEntry, type Launch } from '../common'
import type { Progress } from './contracts'
import { download, providerHeaders, shareTransfer } from './download'

type Installed = Omit<JavaEntry, 'users'>
const javaDir = (root: string) => resolve(root, 'java')
const sharedInstall = shareTransfer()
const manifest = z.object({
  version: z.string().min(1).max(128),
  directory: z.string().regex(/^jdk-[a-zA-Z0-9]{6}$/),
})
const assets = z.array(z.object({
  binary: z.object({ package: z.object({ checksum: z.string(), link: z.string() }) }),
  version: z.object({ major: z.number(), openjdk_version: z.string().min(1).max(128) }),
}))

function javaBin(dir: string) {
  const home = process.platform === 'darwin' ? join(dir, 'Contents', 'Home') : dir
  return join(home, 'bin', 'java')
}

async function executable(path: string) {
  try {
    if (!(await stat(path)).isFile()) return false
    await access(path, constants.X_OK)
    return true
  } catch (error) {
    if (!['ENOENT', 'EACCES', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    return false
  }
}

async function installed(dir: string, major: number): Promise<Installed | undefined> {
  let text: string
  try {
    text = await readFile(join(dir, 'current.json'), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  const entry = manifest.parse(JSON.parse(text))
  const path = javaBin(join(dir, entry.directory))
  if (await executable(path)) return { major, path, version: entry.version }
}

async function latest(major: number, input?: AbortSignal) {
  const os = { linux: 'linux', darwin: 'mac' }[process.platform as string]
  const architecture = { x64: 'x64', arm64: 'aarch64' }[process.arch as string]
  if (!os || !architecture) {
    throw new Error('No managed Java for this platform; configure launch.javaPath')
  }
  const query = new URLSearchParams({ architecture, os, image_type: 'jdk', vendor: 'eclipse' })
  const url = `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?${query}`
  const timeout = AbortSignal.timeout(15000)
  const signal = input ? AbortSignal.any([input, timeout]) : timeout
  const response = await fetch(url, { signal, headers: providerHeaders, redirect: 'error' })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`Could not find Temurin Java ${major} (HTTP ${response.status})`)
  }
  for (const asset of assets.parse(await response.json())) {
    if (asset.version.major !== major) continue
    const { link, checksum } = asset.binary.package
    const source = new URL(link)
    if (source.origin === 'https://github.com' && source.pathname.endsWith('.tar.gz') &&
        source.pathname.startsWith(`/adoptium/temurin${major}-binaries/releases/download/`)) {
      return { url: source.href, checksum, version: asset.version.openjdk_version }
    }
  }
  throw new Error(`Temurin Java ${major} is not available for ${os}/${architecture}`)
}

async function unpackJdk(archive: string, directory: string, signal: AbortSignal) {
  const seen = new Set<string>()
  const symlinks: string[] = []
  let top: string | undefined
  let size = 0
  let complete = false
  let unsafe = false
  const unpack = new Unpack({
    cwd: directory, strip: 1, strict: true, preserveOwner: false, maxDepth: 128,
    maxDecompressionRatio: 1100,
    filter(_path, item) {
      const entry = item as ReadEntry
      const path = entry.path.replace(/\/$/, '')
      const [head, ...rest] = path.split('/')
      const key = rest.join('/')
      const folder = entry.type === 'Directory'
      const link = entry.type === 'SymbolicLink'
      const file = entry.type === 'File' || entry.type === 'OldFile'
      if (/[\\:\0]/.test(path) || [head, ...rest].some(part => !part || part === '.' || part === '..') ||
          (top && head !== top) || seen.has(key) || (!key && !folder) || (!folder && !link && !file) ||
          !Number.isSafeInteger(entry.size) || entry.size < 0) return false
      size += entry.size
      if (size > 8 * 1024 ** 3 || seen.size >= 100000) return false
      if (link) {
        const target = entry.linkpath
        if (!target || posix.isAbsolute(target) || /[\\:\0]/.test(target) ||
            posix.normalize(posix.join(posix.dirname(key), target)).split('/')[0] === '..') return false
        symlinks.push(key)
      }
      top = head
      seen.add(key)
      entry.mode = folder ? 0o700 : ((entry.mode ?? 0) & 0o100) | 0o600
      return true
    },
  })
  unpack.on('ignoredEntry', () => { unsafe = true })
  unpack.on('eof', () => { complete = true })
  // Let tar settle its pending filesystem writes before cleaning up a cancelled staging directory.
  await pipeline(createReadStream(archive), unpack)
  signal.throwIfAborted()
  if (!complete || unsafe) throw new Error('Unsafe or incomplete Temurin archive')
  const base = await realpath(directory) + sep
  for (const link of symlinks) {
    const target = await realpath(join(directory, link))
    if (!target.startsWith(base)) throw new Error('Unsafe Temurin archive link')
  }
}

async function install(
  dir: string, root: string, major: number, current: Installed | undefined, progress: Progress,
) {
  progress.update(0, `Checking Temurin Java ${major}`)
  const release = await latest(major, progress.signal)
  if (current?.version === release.version) {
    progress.update(100, 'Java is up to date')
    return current.path
  }
  const archive = await download(root, release.url, {
    signal: progress.signal,
    update: (percent, message) => progress.update(Math.floor(percent * 0.9), `Temurin Java ${major}: ${message}`),
  }, { algorithm: 'sha256', value: release.checksum })

  progress.update(90, `Extracting Temurin Java ${major}`)
  progress.signal.throwIfAborted()
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const directory = await mkdtemp(join(dir, 'jdk-'))
  let committed = false
  try {
    progress.signal.throwIfAborted()
    await unpackJdk(archive, directory, progress.signal)
    const path = javaBin(directory)
    if (!await executable(path)) throw new Error('Temurin archive has no executable Java binary')
    const candidate = join(directory, '.current.pending')
    const pointer = { version: release.version, directory: basename(directory) }
    await writeFile(candidate, JSON.stringify(pointer), { flag: 'wx', mode: 0o600 })
    progress.signal.throwIfAborted()
    // shortcut: keep older generations until removal, as running JVMs can still need their files.
    renameSync(candidate, join(dir, 'current.json'))
    committed = true
    progress.update(100, `Installed Temurin Java ${release.version}`)
    return path
  } finally {
    if (!committed) await rm(directory, { recursive: true, force: true })
  }
}

export async function ensureJava(
  root: string, major: number, progress: Progress, update = false,
): Promise<string> {
  progress.signal.throwIfAborted()
  const dir = join(javaDir(root), String(javaVersion.parse(major)))
  const current = await installed(dir, major)
  if (current && !update) {
    progress.signal.throwIfAborted()
    progress.update(100, `Using installed Java ${current.version}`)
    return current.path
  }
  return sharedInstall(dir, progress, async shared => {
    const existing = await installed(dir, major)
    if (existing && !update) {
      shared.update(100, `Using installed Java ${existing.version}`)
      return existing.path
    }
    return install(dir, root, major, existing, shared)
  })
}

async function directoryBytes(dir: string): Promise<number> {
  let bytes = 0
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) bytes += await directoryBytes(path)
    else if (entry.isFile()) bytes += (await lstat(path)).size
  }
  return bytes
}

export async function listJava(root: string, check: boolean): Promise<Installed[]> {
  const home = javaDir(root)
  const dirs = await readdir(home, { withFileTypes: true }).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return []
  })
  const entries = await Promise.all(dirs.filter(dir => dir.isDirectory() && /^[1-9]\d?$/.test(dir.name))
    .map(dir => installed(join(home, dir.name), Number(dir.name))))
  const result = entries.filter(entry => entry !== undefined).sort((a, b) => a.major - b.major)
  await Promise.all(result.map(async entry => {
    const dir = join(home, String(entry.major))
    entry.bytes = await directoryBytes(dir).catch(error => {
      if (error.code !== 'ENOENT') throw error
      return undefined // Removal may race an informational listing.
    })
    if (!check) return
    // Remote update checks are advisory and must not hide an offline installation.
    const release = await latest(entry.major).catch(() => undefined)
    if (release && release.version !== entry.version) entry.update = release.version
  }))
  return result
}

export async function removeJava(root: string, major: number): Promise<void> {
  await rm(join(javaDir(root), String(javaVersion.parse(major))), { recursive: true, force: true })
}

export async function resolveJava(root: string, launch: Launch, progress: Progress): Promise<string> {
  if (launch.javaPath === undefined) {
    const major = launch.java === 'auto' ? javaMajor(launch.minecraftVersion) : launch.java
    return ensureJava(root, major, progress)
  }
  progress.signal.throwIfAborted()
  if (!isAbsolute(launch.javaPath) || !await executable(launch.javaPath)) {
    throw new Error('launch.javaPath must be an absolute path to an existing executable')
  }
  progress.signal.throwIfAborted()
  return launch.javaPath
}
