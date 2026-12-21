import { constants } from 'node:fs'
import { copyFile, lstat, mkdtemp, readdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Launch, Software } from '../common'
import type { Progress } from './contracts'
import { download, providerHeaders } from './download'
import { resolveJava } from './java'

const mojang = 'https://piston-meta.mojang.com'
const fabricMeta = 'https://meta.fabricmc.net/v2/versions'
const forgeMaven = 'https://maven.minecraftforge.net/net/minecraftforge/forge'
const neoMaven = 'https://maven.neoforged.net/releases/net/neoforged'
const defaultJar = 'server.jar'

type Checksum = NonNullable<Parameters<typeof download>[3]>
type Artifact = { url: string; hash?: Checksum; mavenPath?: string }

function release(value?: string) {
  if (!value || !/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,127}$/.test(value)) {
    throw new Error('Missing or invalid software version')
  }
  return value
}

function providerUrl(value: string, ...hosts: string[]) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || !hosts.includes(url.host)) {
    throw new Error('Unexpected software download host')
  }
  return url.href
}

function stage(progress: Progress, start: number, end: number): Progress {
  return {
    signal: progress.signal,
    update(percent, message) {
      progress.update(Math.round(start + (end - start) * percent / 100), message)
    },
  }
}

async function metadata(url: string, { signal }: Progress) {
  const response = await fetch(url, { signal, headers: providerHeaders, redirect: 'error' })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`Software metadata request to ${new URL(url).host} failed (HTTP ${response.status})`)
  }
  return response
}

async function vanilla(root: string, minecraft: string, progress: Progress): Promise<Artifact> {
  const manifest = await metadata(`${mojang}/mc/game/version_manifest_v2.json`, progress)
  const { versions } = await manifest.json() as {
    versions: { id: string; url: string; sha1: string }[]
  }
  const version = versions.find(entry => entry.id === minecraft)
  if (!version) throw new Error(`Unknown Minecraft version ${minecraft}`)
  const url = providerUrl(version.url, 'piston-meta.mojang.com')
  const path = await download(root, url, stage(progress, 5, 10), { algorithm: 'sha1', value: version.sha1 })
  const { downloads } = await Bun.file(path).json() as {
    downloads?: { server?: { url: string; sha1: string } }
  }
  if (!downloads?.server) throw new Error(`Minecraft ${minecraft} does not have a server download`)
  const server = downloads.server
  return {
    url: providerUrl(server.url, 'piston-data.mojang.com', 'launcher.mojang.com'),
    hash: { algorithm: 'sha1', value: server.sha1 },
  }
}

async function paper(
  minecraft: string, version: string | undefined, progress: Progress,
): Promise<Artifact> {
  const url = `https://fill.papermc.io/v3/projects/paper/versions/${encodeURIComponent(minecraft)}/builds`
  const builds = await (await metadata(url, progress)).json() as {
    id: number
    channel: string
    downloads: Record<string, { url: string; checksums: { sha256: string } }>
  }[]
  const build = version
    ? builds.find(entry => String(entry.id) === version)
    : builds.find(entry => entry.channel === 'STABLE') ?? builds[0]
  const server = build?.downloads?.['server:default']
  if (!server) throw new Error(`No matching Paper server build for Minecraft ${minecraft}`)
  return {
    url: providerUrl(server.url, 'fill-data.papermc.io'),
    hash: { algorithm: 'sha256', value: server.checksums.sha256 },
  }
}

function latest<T extends { stable: boolean }>(versions: T[]): T | undefined {
  return versions.find(version => version.stable) ?? versions[0]
}

async function fabric(
  minecraft: string, version: string | undefined, progress: Progress,
): Promise<Artifact> {
  const game = `${fabricMeta}/loader/${encodeURIComponent(minecraft)}`
  type Version = { version: string; stable: boolean }
  const [loaderList, installerList] = await Promise.all([
    metadata(game, progress), metadata(`${fabricMeta}/installer`, progress),
  ])
  const loaders = await loaderList.json() as { loader: Version }[]
  const installers = await installerList.json() as Version[]
  const compatible = loaders.map(entry => entry.loader)
  const loader = version ? compatible.find(entry => entry.version === version) : latest(compatible)
  const installer = latest(installers)
  if (!loader || !installer) {
    throw new Error(`No matching Fabric server launcher for Minecraft ${minecraft}`)
  }
  const loaderId = encodeURIComponent(release(loader.version))
  const installerId = encodeURIComponent(release(installer.version))
  return { url: `${game}/${loaderId}/${installerId}/server/jar` }
}

async function mavenVersions(base: string, progress: Progress) {
  const xml = await (await metadata(`${base}/maven-metadata.xml`, progress)).text()
  const versions = xml.matchAll(/<version>([a-zA-Z0-9][a-zA-Z0-9._+-]{0,127})<\/version>/g)
  return Array.from(versions, match => match[1])
}

async function installerArtifact(base: string, artifact: string, version: string, progress: Progress) {
  const coordinate = encodeURIComponent(version)
  const url = `${base}/${coordinate}/${artifact}-${coordinate}-installer.jar`
  const value = (await (await metadata(`${url}.sha1`, progress)).text()).trim()
  return {
    url, hash: { algorithm: 'sha1', value },
    mavenPath: `${new URL(base).pathname.split('/').slice(-3).join('/')}/${version}`,
  } satisfies Artifact
}

async function forge(
  minecraft: string, requested: string | undefined, progress: Progress,
): Promise<Artifact> {
  let version = requested
  if (!version) {
    const url = 'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'
    const { promos } = await (await metadata(url, progress)).json() as { promos: Record<string, string> }
    version = promos[`${minecraft}-latest`]
  }
  if (!version) throw new Error(`No matching Forge release for Minecraft ${minecraft}`)
  const build = release(version)
  const coordinate = build.startsWith(`${minecraft}-`) ? build : `${minecraft}-${build}`
  const versions = await mavenVersions(forgeMaven, progress)
  const available = versions.includes(coordinate)
    ? coordinate
    : versions.find(entry => entry === `${coordinate}-${minecraft}`)
  if (!available) throw new Error(`No Forge release ${version} for Minecraft ${minecraft}`)
  return installerArtifact(forgeMaven, 'forge', available, progress)
}

const numeric = new Intl.Collator('en', { numeric: true })

async function neoforge(
  minecraft: string, requested: string | undefined, progress: Progress,
): Promise<Artifact> {
  const parts = minecraft.split('.')
  const legacy = minecraft === '1.20.1'
  const artifact = legacy ? 'forge' : 'neoforge'
  const base = `${neoMaven}/${artifact}`
  // Since Minecraft 26.1, NeoForge includes the year and a zero for the base release.
  const series = parts[0] === '1' ? parts[1] : `${parts[0]}.${parts[1]}`
  const prefix = legacy ? `${minecraft}-` : `${series}.${parts[2] ?? '0'}.`
  const versions = (await mavenVersions(base, progress)).filter(version => {
    if (!version.startsWith(prefix)) return false
    if (legacy || version === requested) return true
    // Ignore builds marked for Minecraft snapshots when picking a release.
    return /^\d+(?:-beta)?$/.test(version.slice(prefix.length))
  })
  const version = requested
    ? versions.find(entry => entry === requested || (legacy && entry === `${prefix}${requested}`))
    : versions.sort(numeric.compare).at(-1)
  if (!version) throw new Error(`No matching NeoForge release for Minecraft ${minecraft}`)
  return installerArtifact(base, artifact, version, progress)
}

async function checkTree(dir: string) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) await checkTree(join(dir, entry.name))
    else if (!entry.isFile()) throw new Error(`Software installer created an unsafe entry: ${entry.name}`)
  }
}

async function logTail(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let tail = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return (tail + decoder.decode()).trim()
    tail = (tail + decoder.decode(value, { stream: true })).slice(-2048)
  }
}

async function runInstaller(java: string, installer: string, data: string, progress: Progress) {
  progress.signal.throwIfAborted()
  const scratch = await mkdtemp(join(tmpdir(), 'ownhost-installer-'))
  const name = 'ownhost-installer.jar'
  try {
    const path = join(scratch, name)
    await copyFile(installer, path, constants.COPYFILE_EXCL)
    progress.update(80, 'Running the server installer')
    progress.signal.throwIfAborted()
    const command = [java, '-Djava.awt.headless=true', `-Duser.home=${scratch}`, '-jar', path, '--installServer']
    const child = Bun.spawn(command, {
      cwd: data, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe',
      signal: progress.signal, killSignal: 'SIGKILL',
    })
    const [code, stdout, stderr] = await Promise.all([
      child.exited, logTail(child.stdout), logTail(child.stderr),
    ])
    progress.signal.throwIfAborted()
    if (code !== 0) throw new Error(`Software installer failed (exit ${code}): ${stderr || stdout}`)
    await checkTree(data)
    await rm(join(data, `${name}.log`), { force: true })
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

async function installedLaunch(data: string, mavenPath: string, launch: Launch): Promise<Launch> {
  const argsFile = `libraries/${mavenPath}/unix_args.txt`
  if (await Bun.file(join(data, argsFile)).exists()) return { ...launch, mode: 'args', argsFile }

  const version = mavenPath.split('/').at(-1)
  for (const jar of [`forge-${version}.jar`, `forge-${version}-universal.jar`]) {
    if (await Bun.file(join(data, jar)).exists()) return { ...launch, jar }
  }
  throw new Error('Software installer did not produce a recognized server launcher')
}

export async function installSoftware(
  root: string, data: string, software: Software, launch: Launch, progress: Progress,
): Promise<Launch> {
  const { type } = software
  if (type === 'modrinth') throw new Error('Use the modpack installer for Modrinth')
  const minecraft = release(software.minecraftVersion)
  const version = software.version === undefined ? undefined : release(software.version)
  progress.signal.throwIfAborted()
  if (!(await lstat(data)).isDirectory() || (await readdir(data)).length > 0) {
    throw new Error('Software installation requires an empty staging directory')
  }
  const directory = await realpath(data)
  progress.update(5, `Resolving ${type} for Minecraft ${minecraft}`)
  const providers = {
    vanilla: () => vanilla(root, minecraft, progress),
    paper: () => paper(minecraft, version, progress),
    fabric: () => fabric(minecraft, version, progress),
    forge: () => forge(minecraft, version, progress),
    neoforge: () => neoforge(minecraft, version, progress),
  }
  const artifact = await providers[type]()
  const { mavenPath } = artifact
  const transfer = stage(progress, 10, mavenPath ? 55 : 95)
  const cached = await download(root, artifact.url, transfer, artifact.hash)
  progress.signal.throwIfAborted()
  const result: Launch = {
    ...launch, minecraftVersion: minecraft, distribution: type, mode: 'jar', cwd: '.',
    jar: defaultJar, executable: undefined, argsFile: undefined,
  }
  if (!mavenPath) {
    await copyFile(cached, join(directory, defaultJar), constants.COPYFILE_EXCL)
    progress.signal.throwIfAborted()
    progress.update(100, 'Server launcher installed')
    return result
  }
  const java = await resolveJava(root, result, stage(progress, 55, 80))
  await runInstaller(java, cached, directory, progress)
  const installed = await installedLaunch(directory, mavenPath, result)
  progress.signal.throwIfAborted()
  progress.update(100, 'Server launcher installed')
  return installed
}
