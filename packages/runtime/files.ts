import { chmodSync, createWriteStream, lstatSync, mkdirSync, renameSync, type BigIntStats } from 'node:fs'
import { cp, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { parse } from 'yaml'
import { id, type Action, type Args } from '../common'
import type { FileHooks } from './contracts'
import { archiveStream, attachment, fileStream, saveStream, unpackArchive } from './files-archive'
import {
  children, gamePath, isStagingName, maxMetadataBytes, parts, readSmall, replaceFile, requireDirectory,
  resolveEntry, safeError, staged, statAt, text, unchanged,
} from './files-path'
import { playerList, readPlayers, updatePlayers } from './files-players'
import { getProperties, setProperty } from './files-properties'

function scope(base: string, args: Args) {
  const parsed = id.safeParse(args.id)
  if (!parsed.success) throw new Error('Invalid server or template ID')
  if (args.template !== undefined && typeof args.template !== 'boolean') {
    throw new Error('template must be boolean')
  }
  const serverId = parsed.data
  const template = args.template === true
  const namespace = template ? 'templates' : 'servers'
  const root = join(base, namespace, serverId)
  const managed = template ? 'template.yaml' : 'ownhost.yaml'
  const check = () => {
    requireDirectory(join(base, namespace))
    requireDirectory(root)
  }
  check()
  return {
    root, serverId, template, check,
    entry: (segments: string[]) => {
      check()
      return resolveEntry(root, segments)
    },
    managed: (segments: string[]) => segments.length === 1 && segments[0].toLowerCase() === managed,
  }
}

type Scope = ReturnType<typeof scope>

function writable(selected: Scope, segments: string[]) {
  if (!segments.length || selected.managed(segments)) {
    throw new Error('Cannot remove or replace the root or managed configuration')
  }
}

function archivePlan(selected: Scope, source: string, destination: string[]) {
  const moves: { source: string; destination: string[] }[] = []
  let config: { source: string; destination: string[]; expected?: BigIntStats } | undefined
  function inspect(source: string, destination: string[]) {
    const target = selected.entry(destination)
    const stat = statAt(source)!
    if (selected.managed(destination)) {
      if (config) throw new Error('Archive contains more than one managed configuration')
      if (!stat.isFile() || target.stat?.isDirectory()) {
        throw new Error('Managed configuration must be a regular YAML file')
      }
      config = { source, destination, expected: target.stat }
    } else if (!target.stat) {
      moves.push({ source, destination })
    } else if (target.stat.isDirectory() && stat.isDirectory()) {
      for (const name of children(source)) inspect(join(source, name), [...destination, name])
    } else {
      throw new Error('Destination already exists')
    }
  }
  inspect(source, destination)
  return { moves, config }
}

async function safely<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    throw safeError(error)
  }
}

export function files(hooks: FileHooks) {
  async function applyYaml(
    selected: Scope, source: string, destination: string[], expected: BigIntStats | undefined,
  ) {
    const bytes = readSmall(source, statAt(source)!)
    let config: unknown
    try {
      config = parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes), { stringKeys: true })
    } catch {
      throw new Error('Invalid managed YAML')
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      throw new Error('Managed YAML must be a mapping')
    }
    unchanged(expected, selected.entry(destination).stat)
    await hooks.apply(selected.serverId, selected.template, config)
  }

  async function extract(
    selected: Scope, archive: ReturnType<Scope['entry']>, stage: string, destination: string[],
  ) {
    const unpacked = await unpackArchive(archive.path, archive.stat!, stage)
    const { moves, config } = archivePlan(selected, unpacked, destination)
    if (config) await applyYaml(selected, config.source, config.destination, config.expected)
    // shortcut: existing directories merge without overwriting files; use a new destination for an atomic tree install.
    for (const move of moves) {
      const target = selected.entry(move.destination)
      unchanged(undefined, target.stat)
      renameSync(move.source, target.path)
    }
  }

  async function metadata(selected: Scope, action: Action, args: Args) {
    if (selected.template) throw new Error('Properties and player actions require a server')
    const list = action.startsWith('players.') ? playerList(args) : undefined
    const config = hooks.runningConfig?.(selected.serverId) ?? hooks.servers().find(s => s.id === selected.serverId)?.config
    const segments = [...gamePath(selected.root, config), list ? `${list}.json` : 'server.properties']
    const { path, stat } = selected.entry(segments)
    const fallback = list ? '[]' : ''
    const bytes = stat ? readSmall(path, stat) : Buffer.from(fallback)
    let updated: Buffer
    if (list) {
      const entries = readPlayers(bytes, list)
      if (action === 'players.list') return entries
      updatePlayers(entries, list, action, args)
      updated = Buffer.from(JSON.stringify(entries, null, 2) + '\n')
    } else {
      if (action === 'properties.get') return getProperties(bytes)
      updated = setProperty(bytes, text(args, 'key'), text(args, 'value'))
      if (updated === bytes) return
    }
    if (updated.length > maxMetadataBytes) throw new Error('Configuration file is too large')
    await staged(selected.root, async stage => {
      const file = join(stage, 'file')
      await writeFile(file, updated, { flag: 'wx', mode: 0o600 })
      selected.check()
      replaceFile(file, selected.root, segments, stat)
    })
    hooks.change()
  }

  async function manage(selected: Scope, action: Action, args: Args) {
    const segments = parts(text(args, 'path'))
    const source = selected.entry(segments)
    switch (action) {
      case 'files.list': {
        requireDirectory(source.path)
        return children(source.path).map(name => {
          const stat = lstatSync(join(source.path, name))
          return { name, directory: stat.isDirectory(), size: stat.size }
        })
      }
      case 'files.mkdir':
        writable(selected, segments)
        mkdirSync(source.path, { mode: 0o700 })
        return
      case 'files.delete':
        writable(selected, segments)
        await rm(source.path, { recursive: true })
        return
    }

    if (!source.stat) throw new Error('File or directory not found')
    const destination = parts(text(args, 'dest'))
    const target = selected.entry(destination)
    if (action === 'files.extract') {
      await staged(selected.root, stage => extract(selected, source, stage, destination))
      return
    }
    if (action === 'files.copy' && selected.managed(destination)) {
      unchanged(source.stat, selected.entry(segments).stat)
      await applyYaml(selected, source.path, destination, target.stat)
      return
    }

    writable(selected, destination)
    unchanged(undefined, target.stat)
    if ((action === 'files.move' || action === 'files.copy') &&
        segments.every((segment, index) => segment === destination[index])) {
      throw new Error('Destination is inside the source')
    }
    if (action === 'files.move') {
      writable(selected, segments)
      renameSync(source.path, target.path)
      return
    }

    await staged(selected.root, async stage => {
      const pending = join(stage, 'file')
      if (action === 'files.compress') {
        const directory = source.stat!.isDirectory()
        const cwd = directory ? source.path : dirname(source.path)
        const member = directory ? '.' : `./${basename(source.path)}`
        const stream = archiveStream(cwd, member)
        await pipeline(stream, createWriteStream(pending, { flags: 'wx', mode: 0o600 }))
      } else if (action === 'files.copy') {
        await cp(source.path, pending, {
          recursive: true, errorOnExist: true, force: false,
          filter(path) {
            if (isStagingName(basename(path))) return false
            statAt(path)
            return true
          },
        })
      } else {
        throw new Error('Unknown file action')
      }
      const current = selected.entry(destination)
      unchanged(undefined, current.stat)
      renameSync(pending, current.path)
    })
  }

  return {
    call(action: Action, args: Args): Promise<unknown> {
      return safely(async () => {
        const selected = scope(hooks.root, args)
        if (action.startsWith('properties.') || action.startsWith('players.')) {
          return metadata(selected, action, args)
        }
        if (!action.startsWith('files.')) throw new Error('Unknown file action')
        const result = await manage(selected, action, args)
        if (action !== 'files.list') hooks.change()
        return result
      })
    },
    download(args: Args): Promise<Response> {
      return safely(async () => {
        const selected = scope(hooks.root, args)
        const { path, stat } = selected.entry(parts(text(args, 'path')))
        if (!stat) throw new Error('File or directory not found')
        if (stat.isDirectory()) return attachment(archiveStream(path, '.'), path, true)
        return attachment(fileStream(path, stat), path, false, stat.size)
      })
    },
    upload(args: Args, body: ReadableStream<Uint8Array>): Promise<void> {
      return safely(async () => {
        const selected = scope(hooks.root, args)
        const segments = parts(text(args, 'path'))
        const target = selected.entry(segments)
        if (args.extract !== undefined && typeof args.extract !== 'boolean') {
          throw new Error('extract must be boolean')
        }
        if (args.extract && selected.managed(segments)) {
          throw new Error('Managed configuration must be a regular YAML file')
        }
        if (!args.extract && (!segments.length || target.stat?.isDirectory())) {
          throw new Error('Upload requires a file path')
        }
        await staged(selected.root, async stage => {
          const pending = join(stage, 'upload')
          await saveStream(body, pending)
          selected.check()
          if (args.extract) {
            await extract(selected, { path: pending, stat: statAt(pending) }, stage, segments)
          } else if (selected.managed(segments)) {
            await applyYaml(selected, pending, segments, target.stat)
          } else {
            if (target.stat) chmodSync(pending, 0o600 | Number(target.stat.mode & 0o100n))
            replaceFile(pending, selected.root, segments, target.stat)
          }
        })
        hooks.change()
      })
    },
  }
}
