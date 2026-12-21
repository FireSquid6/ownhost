import { closeSync, constants, createWriteStream, mkdirSync } from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fromFdPromise, type Entry, type ZipFile } from 'yauzl'
import { z } from 'zod'
import type { Launch, Pack, Software } from '../common'
import type { Progress } from './contracts'
import { download, providerHeaders } from './download'
import { maxMetadataBytes, openFile, parts, requireDirectory, statAt } from './files-path'
import { installSoftware } from './software'

const api = 'https://api.modrinth.com/v2'
const maxEntries = 20_000
const maxExpandedBytes = 4 * 1024 ** 3
const modrinthCdn = 'https://cdn.modrinth.com'
const downloadOrigins = new Set([
  modrinthCdn, 'https://github.com', 'https://raw.githubusercontent.com', 'https://gitlab.com',
])
const versionName = z.string().regex(/^[a-z\d][a-z\d.+_-]*$/i).max(100)
const identifiers = /^[a-z\d][a-z\d_-]*$/i
const sha512 = z.string().regex(/^[a-f\d]{128}$/i)
const hashes = z.object({ sha512 })
const requirement = z.enum(['required', 'optional', 'unsupported'])
const packIndex = z.object({
  game: z.literal('minecraft'),
  formatVersion: z.literal(1),
  dependencies: z.record(z.string(), versionName).and(z.object({ minecraft: versionName })),
  files: z.array(z.object({
    path: z.string(),
    hashes,
    env: z.object({ server: requirement }).optional(),
    downloads: z.array(z.string()).min(1),
  })).max(maxEntries),
})
const hit = z.object({
  project_id: z.string(), slug: z.string(), title: z.string(), description: z.string(),
})
const version = z.object({
  game_versions: z.array(z.string()),
  files: z.array(z.object({ filename: z.string(), primary: z.boolean(), url: z.string(), hashes })),
})

type PackFile = z.infer<typeof packIndex>['files'][number]

async function modrinthJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(`${api}${path}`, {
    headers: { ...providerHeaders, Accept: 'application/json' },
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`Modrinth API returned HTTP ${response.status}`)
  }
  return response.json()
}

export async function searchPacks(query: string): Promise<Pack[]> {
  query = query.trim()
  const params = new URLSearchParams({
    query,
    facets: JSON.stringify([['project_type:modpack'], ['server_side:required', 'server_side:optional']]),
    index: query ? 'relevance' : 'downloads',
  })
  const { hits } = z.object({ hits: z.array(hit) }).parse(await modrinthJson(`/search?${params}`))
  return hits.map(({ project_id, ...pack }) => ({ id: project_id, ...pack }))
}

function projectReference(project: string, requested?: string) {
  let slug = project.trim()
  if (slug.includes('/')) {
    const url = new URL(slug)
    const site = url.origin === 'https://modrinth.com' || url.origin === 'https://www.modrinth.com'
    if (!site || url.username || url.password) throw new Error('Expected a Modrinth modpack URL')
    const modpackPath = /^\/modpack\/([^/]+)(?:\/version\/([^/]+))?\/?$/
    const match = modpackPath.exec(url.pathname)
    if (!match) throw new Error('Expected a Modrinth modpack URL')
    slug = decodeURIComponent(match[1])
    requested ??= match[2] && decodeURIComponent(match[2])
  }
  if (!identifiers.test(slug)) throw new Error('Expected a Modrinth project slug or ID')
  return { slug, requested: requested === undefined ? undefined : versionName.parse(requested) }
}

function approvedUrl(value: string): URL | undefined {
  const url = URL.parse(value)
  if (url && downloadOrigins.has(url.origin) && !url.username && !url.password && !url.hash) return url
}

async function archivePath(root: string, software: Software, progress: Progress): Promise<string> {
  if (software.file) {
    if (software.project || software.version) {
      throw new Error('Choose an uploaded pack or a Modrinth project')
    }
    return software.file
  }
  if (!software.project) throw new Error('A Modrinth project or uploaded pack is required')
  const { slug, requested } = projectReference(software.project, software.version)
  const path = `/project/${encodeURIComponent(slug)}/version`
  const params = new URLSearchParams({ limit: '1' })
  if (software.minecraftVersion) params.set('game_versions', JSON.stringify([software.minecraftVersion]))
  const suffix = requested ? `/${encodeURIComponent(requested)}` : `?${params}`
  const response = await modrinthJson(`${path}${suffix}`, progress.signal)
  const selected = requested ? version.parse(response) : z.array(version).parse(response)[0]
  if (!selected) throw new Error('No compatible Modrinth version found')
  if (software.minecraftVersion && !selected.game_versions.includes(software.minecraftVersion)) {
    throw new Error('The selected Modrinth version does not support the requested Minecraft version')
  }
  const packs = selected.files.filter(file => file.filename.toLowerCase().endsWith('.mrpack'))
  const pack = packs.find(file => file.primary) ?? packs[0]
  const url = pack && approvedUrl(pack.url)
  if (!url || url.origin !== modrinthCdn) {
    throw new Error('Modrinth version has no approved .mrpack download')
  }
  return download(root, url.href, progress, { algorithm: 'sha512', value: pack.hashes.sha512 })
}

function packPath(path: string): string[] {
  const segments = parts(path)
  if (path.length > 1024 || segments.length > 64 || !segments.length || segments.join('/') !== path) {
    throw new Error('Invalid modpack path')
  }
  for (const segment of segments) {
    // Windows treats these as aliases or device names, not ordinary files.
    if (/[<>:"|?*]|[ .]$/.test(segment) ||
        /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(segment)) {
      throw new Error('Invalid modpack path')
    }
  }
  return segments
}

function recordPath(paths: Map<string, string>, segments: string[]) {
  let name = ''
  for (const segment of segments) {
    name = name ? `${name}/${segment}` : segment
    const key = name.normalize('NFC').toLowerCase()
    const seen = paths.get(key)
    if (seen && seen !== name) throw new Error(`Conflicting modpack paths: ${seen} and ${name}`)
    paths.set(key, name)
  }
}

async function openPack(file: string): Promise<ZipFile> {
  const stat = statAt(file)
  if (!stat?.isFile()) throw new Error('Modpack must be a regular file')
  const fd = openFile(file, stat)
  try {
    return await fromFdPromise(fd, { strictFileNames: true, autoClose: false })
  } catch (error) {
    closeSync(fd)
    throw error
  }
}

async function readArchive(zip: ZipFile, signal: AbortSignal) {
  if (zip.entryCount > maxEntries) throw new Error('Modpack ZIP has too many entries')
  const entries = new Map<string, Entry>()
  const paths = new Map<string, string>()
  let expanded = 0
  for await (const entry of zip.eachEntry()) {
    signal.throwIfAborted()
    const directory = entry.fileName.endsWith('/')
    const name = directory ? entry.fileName.slice(0, -1) : entry.fileName
    recordPath(paths, packPath(name))
    const type = (entry.externalFileAttributes >>> 16) & 0o170000
    if (type && type !== (directory ? 0o040000 : 0o100000)) {
      throw new Error('Modpack ZIP must not contain links or special files')
    }
    expanded += entry.uncompressedSize
    if (expanded > maxExpandedBytes) throw new Error('Modpack ZIP is too large when expanded')
    if (entries.has(name)) throw new Error(`Duplicate modpack ZIP entry: ${name}`)
    entries.set(name, entry)
  }
  const manifest = entries.get('modrinth.index.json')
  if (!manifest || manifest.fileName.endsWith('/') || manifest.uncompressedSize > maxMetadataBytes) {
    throw new Error('Modpack ZIP needs a small modrinth.index.json file')
  }
  const chunks: Buffer[] = []
  for await (const chunk of await zip.openReadStreamPromise(manifest)) {
    signal.throwIfAborted()
    chunks.push(chunk)
  }
  const content = Buffer.concat(chunks)
  if (Bun.hash.crc32(content) !== manifest.crc32) {
    throw new Error('Modpack ZIP index checksum does not match')
  }
  return { index: packIndex.parse(JSON.parse(content.toString('utf8'))), entries }
}

const loaders = { forge: 'forge', neoforge: 'neoforge', 'fabric-loader': 'fabric' } as const

function serverSoftware(dependencies: z.infer<typeof packIndex>['dependencies']): Software {
  const { minecraft, ...other } = dependencies
  const names = Object.keys(other)
  if (!names.length) return { type: 'vanilla', minecraftVersion: minecraft }
  const name = names[0]
  if (names.length !== 1 || !Object.hasOwn(loaders, name)) {
    throw new Error(`Unsupported modpack dependencies: ${names.join(', ')}`)
  }
  return { type: loaders[name as keyof typeof loaders], minecraftVersion: minecraft, version: other[name] }
}

function serverFiles(files: PackFile[], entries: Map<string, Entry>) {
  const plan = new Map<string, PackFile | Entry>()
  const paths = new Map<string, string>()
  const add = (name: string, item: PackFile | Entry) => {
    recordPath(paths, packPath(name))
    // EULA acceptance belongs to Ownhost, not imported files.
    if (name.toLowerCase() !== 'eula.txt') plan.set(name, item)
  }
  const manifestPaths = new Set<string>()
  for (const file of files) {
    if (file.env && file.env.server !== 'required') continue
    if (manifestPaths.has(file.path)) throw new Error(`Duplicate modpack download: ${file.path}`)
    manifestPaths.add(file.path)
    add(file.path, file)
  }
  for (const layer of ['overrides/', 'server-overrides/']) {
    for (const entry of entries.values()) {
      if (entry.fileName.startsWith(layer) && !entry.fileName.endsWith('/')) {
        add(entry.fileName.slice(layer.length), entry)
      }
    }
  }
  for (const name of plan.keys()) {
    const segments = name.split('/')
    segments.pop()
    while (segments.length) {
      if (plan.has(segments.join('/'))) throw new Error(`Modpack path conflicts with a file: ${name}`)
      segments.pop()
    }
  }
  return plan
}

function targetFile(data: string, name: string): string {
  let parent = data
  requireDirectory(parent)
  const segments = name.split('/')
  const basename = segments.pop()!
  for (const segment of segments) {
    parent = join(parent, segment)
    const stat = statAt(parent)
    if (!stat) mkdirSync(parent)
    else if (!stat.isDirectory()) throw new Error(`Modpack destination is not a directory: ${name}`)
  }
  return join(parent, basename)
}

async function fetchPackFile(root: string, file: PackFile, progress: Progress): Promise<string> {
  let cause: unknown
  for (const value of file.downloads) {
    const url = approvedUrl(value)
    if (!url) continue
    try {
      return await download(root, url.href, progress, { algorithm: 'sha512', value: file.hashes.sha512 })
    } catch (error) {
      progress.signal.throwIfAborted()
      cause = error
    }
  }
  throw new Error(`No successful approved download for ${file.path}`, { cause })
}

function phase(progress: Progress, start: number, end: number): Progress {
  return {
    signal: progress.signal,
    update(percent, message) {
      progress.update(Math.round(start + (end - start) * percent / 100), message)
    },
  }
}

async function extract(zip: ZipFile, entry: Entry, target: string, signal: AbortSignal) {
  let checksum = 0
  await pipeline(
    await zip.openReadStreamPromise(entry),
    async function* (chunks) {
      for await (const chunk of chunks) {
        checksum = Bun.hash.crc32(chunk, checksum)
        yield chunk
      }
      if (checksum !== entry.crc32) {
        throw new Error(`Modpack ZIP checksum does not match: ${entry.fileName}`)
      }
    },
    createWriteStream(target, { flags: 'wx', mode: 0o644 }),
    { signal },
  )
}

export async function installPack(
  root: string, data: string, software: Software, launch: Launch, progress: Progress,
): Promise<Launch> {
  const { signal } = progress
  signal.throwIfAborted()
  progress.update(0, 'Reading Modrinth pack')
  const zip = await openPack(await archivePath(root, software, phase(progress, 0, 15)))
  try {
    const { index, entries } = await readArchive(zip, signal)
    const loader = serverSoftware(index.dependencies)
    if (software.minecraftVersion && loader.minecraftVersion !== software.minecraftVersion) {
      throw new Error(`Modpack requires Minecraft ${loader.minecraftVersion}`)
    }
    const plan = serverFiles(index.files, entries)
    signal.throwIfAborted()
    const resolved = await installSoftware(root, data, loader, launch, phase(progress, 15, 65))
    let done = 0
    for (const [name, file] of plan) {
      signal.throwIfAborted()
      const range = phase(progress, 65 + 34 * done / plan.size, 65 + 34 * (done + 1) / plan.size)
      done++
      range.update(0, `Installing ${name}`)
      const target = targetFile(data, name)
      if ('fileName' in file) await extract(zip, file, target, signal)
      else await copyFile(await fetchPackFile(root, file, range), target, constants.COPYFILE_EXCL)
    }
    signal.throwIfAborted()
    progress.update(100, 'Modrinth pack installed')
    return resolved
  } finally {
    zip.close()
  }
}
