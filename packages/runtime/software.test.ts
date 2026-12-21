import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launchSchema, type Launch, type Software } from '../common'
import type { Progress } from './contracts'
import { installSoftware } from './software'

const mojang = 'https://piston-meta.mojang.com'
const paper = 'https://fill.papermc.io/v3/projects/paper/versions/1.21.11/builds'
const fabric = 'https://meta.fabricmc.net/v2/versions'
const forge = 'https://maven.minecraftforge.net/net/minecraftforge/forge'
const neo = 'https://maven.neoforged.net/releases/net/neoforged/neoforge'
const jar = 'fake jar bytes'
const hash = (algorithm: 'sha1' | 'sha256', value: string) => createHash(algorithm).update(value).digest('hex')

let root: string
let data: string
let progress: Progress
let updates: number[]
let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>>

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'ownhost-software-test-'))
  data = join(root, 'data')
  await mkdir(data)
  updates = []
  progress = { signal: new AbortController().signal, update: percent => updates.push(percent) }
  fetchSpy = spyOn(globalThis, 'fetch')
})

afterEach(async () => {
  fetchSpy.mockRestore()
  await rm(root, { recursive: true, force: true })
})

function routes(fixtures: Record<string, string | object>) {
  const respond = async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = input instanceof Request ? input.url : String(input)
    if (!(url in fixtures)) throw new Error(`Unexpected request: ${url}`)
    expect(new Headers(init?.headers).get('User-Agent')).toContain('Ownhost')
    const response = fixtures[url]
    if (response instanceof Response) return response
    return typeof response === 'string' ? new Response(response) : Response.json(response)
  }
  fetchSpy.mockImplementation(Object.assign(respond, { preconnect: fetch.preconnect }))
}

function install(software: Software, launch = launchSchema.parse({})) {
  return installSoftware(root, data, software, launch, progress)
}

function vanillaRoutes(server: string) {
  const url = `${mojang}/v1/packages/version.json`
  const version = JSON.stringify({ downloads: { server: { url: server, sha1: hash('sha1', jar) } } })
  routes({
    [`${mojang}/mc/game/version_manifest_v2.json`]: {
      versions: [{ id: '1.20.1', url, sha1: hash('sha1', version) }],
    },
    [url]: version,
    [server]: jar,
  })
}

function paperBuild(id: number, channel: string, payload = jar) {
  const url = `https://fill-data.papermc.io/v1/objects/build-${id}.jar`
  return {
    id, channel,
    downloads: { 'server:default': { url, checksums: { sha256: hash('sha256', payload) } } },
  }
}

function maven(base: string, module: string, versions: string[], chosen: string) {
  const url = `${base}/${chosen}/${module}-${chosen}-installer.jar`
  return {
    [`${base}/maven-metadata.xml`]: `<versions>${versions.map(id => `<version>${id}</version>`).join('')}</versions>`,
    [`${url}.sha1`]: hash('sha1', jar),
    [url]: jar,
  }
}

async function fakeJava(body: string): Promise<Launch> {
  const javaPath = join(root, 'java')
  await writeFile(javaPath, `#!${process.execPath}
    const args = process.argv.slice(2);
    if (!args.includes('-Djava.awt.headless=true') || args.at(-1) !== '--installServer') process.exit(10);
    const jar = args[args.indexOf('-jar') + 1];
    if (await Bun.file(jar).text() !== ${JSON.stringify(jar)}) process.exit(11);
    ${body}
  `, { mode: 0o700 })
  return launchSchema.parse({ javaPath, jvmArgs: ['-XX:+UseG1GC'] })
}

function writeArgs(path: string) {
  return `
    const { mkdir } = await import('node:fs/promises');
    await mkdir(${JSON.stringify(dirname(path))}, { recursive: true });
    await Bun.write(${JSON.stringify(path)}, 'fake args');
  `
}

describe('installSoftware', () => {
  test('resolves Vanilla, checks both Mojang hashes and replaces launch paths without needing Java', async () => {
    vanillaRoutes('https://piston-data.mojang.com/v1/objects/vanilla.jar')
    const launch = launchSchema.parse({
      mode: 'custom', executable: 'custom-app', cwd: 'old-cwd', argsFile: 'old-args',
      javaPath: '/missing-java', jar: 'old.jar', args: ['nogui'], env: { FOO: 'bar' },
    })
    const result = await install({ type: 'vanilla', minecraftVersion: '1.20.1' }, launch)
    expect(result).toEqual({
      ...launch, distribution: 'vanilla', minecraftVersion: '1.20.1', mode: 'jar', cwd: '.',
      jar: 'server.jar', executable: undefined, argsFile: undefined,
    })
    expect(await Bun.file(join(data, result.jar)).text()).toBe(jar)
    expect(updates.at(-1)).toBe(100)
    expect(updates).toEqual(updates.toSorted((first, second) => first - second))
  })

  test('rejects artifact URLs outside the provider, including HTTPS redirects', async () => {
    vanillaRoutes('https://unapproved.example.com/download')
    await expect(install({ type: 'vanilla', minecraftVersion: '1.20.1' })).rejects.toThrow('download host')

    const build = paperBuild(10, 'STABLE')
    routes({
      [paper]: [build],
      [build.downloads['server:default'].url]: Response.redirect('https://unapproved.example.com/download'),
    })
    await expect(install({ type: 'paper', minecraftVersion: '1.21.11' })).rejects.toThrow('unapproved host')
    expect(await readdir(data)).toEqual([])
  })

  test.each([
    { requested: undefined, expected: 10 },
    { requested: '12', expected: 12 },
  ])('uses the requested Paper build or the first stable build ($expected)', async ({ requested, expected }) => {
    const builds = [paperBuild(12, 'ALPHA'), paperBuild(10, 'STABLE'), paperBuild(9, 'STABLE')]
    routes({ [paper]: builds, [`https://fill-data.papermc.io/v1/objects/build-${expected}.jar`]: jar })
    const launch = await install({ type: 'paper', minecraftVersion: '1.21.11', version: requested })
    expect(launch).toMatchObject({ distribution: 'paper', mode: 'jar' })
    expect(await Bun.file(join(data, launch.jar)).text()).toBe(jar)
  })

  test('does not stage a Paper download whose checksum is wrong', async () => {
    routes({
      [paper]: [paperBuild(10, 'STABLE')],
      'https://fill-data.papermc.io/v1/objects/build-10.jar': 'incorrect jar',
    })
    await expect(install({ type: 'paper', minecraftVersion: '1.21.11' })).rejects.toThrow('checksum mismatch')
    expect(await readdir(data)).toEqual([])
  })

  test('downloads a Fabric server launcher for the requested compatible loader and stable installer', async () => {
    const game = `${fabric}/loader/1.21.11`
    routes({
      [game]: [
        { loader: { version: '0.20.1', stable: true } }, { loader: { version: '0.19.0', stable: true } },
      ],
      [`${fabric}/installer`]: [{ version: '2.0.0', stable: false }, { version: '1.1.1', stable: true }],
      [`${game}/0.19.0/1.1.1/server/jar`]: jar,
    })
    await expect(install({ type: 'fabric', minecraftVersion: '1.21.11', version: 'other' }))
      .rejects.toThrow('No matching Fabric server launcher')
    const launch = await install({ type: 'fabric', minecraftVersion: '1.21.11', version: '0.19.0' })
    expect(launch).toMatchObject({ distribution: 'fabric', mode: 'jar' })
    expect(await Bun.file(join(data, launch.jar)).text()).toBe(jar)
  })

  test('runs the latest Forge installer and uses its argument file without executing scripts', async () => {
    const version = '1.20.1-47.4.32'
    const argsFile = `libraries/net/minecraftforge/forge/${version}/unix_args.txt`
    routes({
      'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json': {
        promos: { '1.20.1-latest': '47.4.32', '1.20.1-recommended': '47.4.10' },
      },
      ...maven(forge, 'forge', [version], version),
    })
    const launch = await fakeJava(writeArgs(argsFile) + "await Bun.write('ownhost-installer.jar.log', 'logs');")
    const result = await install({ type: 'forge', minecraftVersion: '1.20.1' }, launch)
    expect(result).toMatchObject({ ...launch, minecraftVersion: '1.20.1', mode: 'args', argsFile })
    expect(await readdir(data)).toEqual(['libraries'])
  })

  test('runs the selected legacy Forge installer and returns its universal jar', async () => {
    const version = '1.7.10-10.13.4.1614-1.7.10'
    const launcher = `forge-${version}-universal.jar`
    routes(maven(forge, 'forge', [version], version))
    const launch = await fakeJava(`await Bun.write(${JSON.stringify(launcher)}, 'launcher');`)
    const result = await install({ type: 'forge', minecraftVersion: '1.7.10', version: '10.13.4.1614' }, launch)
    expect(result).toMatchObject({ distribution: 'forge', mode: 'jar', jar: launcher })
  })

  test.each([
    { minecraftVersion: '1.21.1', chosen: '21.1.210', older: '21.1.99', other: '21.11.400' },
    { minecraftVersion: '26.4', chosen: '26.4.0.17-beta', older: '26.4.0.9-beta', other: '26.4.1.4-beta' },
  ])('selects the latest compatible NeoForge build for $minecraftVersion', async ({ minecraftVersion, chosen, older, other }) => {
    const argsFile = `libraries/net/neoforged/neoforge/${chosen}/unix_args.txt`
    routes(maven(neo, 'neoforge', [older, chosen, other, `${chosen}+snapshot-9`], chosen))
    const launch = await fakeJava(writeArgs(argsFile))
    const result = await install({ type: 'neoforge', minecraftVersion }, launch)
    expect(result).toMatchObject({ distribution: 'neoforge', minecraftVersion, mode: 'args', argsFile })
  })

  test('reports installer failures and rejects symlinks in installer output', async () => {
    const version = '1.20.1-47.4.32'
    routes(maven(forge, 'forge', [version], version))
    const software = { type: 'forge', minecraftVersion: '1.20.1', version } as const
    const failure = await fakeJava("console.error('fake failure'); process.exit(2);")
    await expect(install(software, failure)).rejects.toThrow('exit 2): fake failure')
    const link = await fakeJava(`
      const { symlink } = await import('node:fs/promises');
      await symlink(${JSON.stringify(root)}, 'unsafe');
    `)
    await expect(install(software, link)).rejects.toThrow('unsafe entry')
  })

  test('never fetches when the staging directory is nonempty or a symlink, or the version is a path', async () => {
    routes({})
    const software = { type: 'vanilla', minecraftVersion: '1.20.1' } as const
    await expect(install({ ...software, minecraftVersion: '../1.20.1' })).rejects.toThrow('invalid software version')
    await expect(install({ type: 'modrinth', project: 'modpack' })).rejects.toThrow('modpack installer')
    await writeFile(join(data, 'keep'), 'keep')
    await expect(install(software)).rejects.toThrow('empty staging directory')
    expect(await Bun.file(join(data, 'keep')).text()).toBe('keep')
    const link = join(root, 'link')
    await symlink(data, link)
    await expect(installSoftware(root, link, software, launchSchema.parse({}), progress))
      .rejects.toThrow('empty staging directory')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
