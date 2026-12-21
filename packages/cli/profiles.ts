import { constants } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { CliError } from './io'

interface Profile {
  url: string
  token: string
}
export interface GlobalOptions {
  dataDir?: string
  profile?: string
  url?: string
  json?: boolean
  local?: boolean
}
export interface Connection {
  url?: string
  token?: string
  socket?: string
}

export function dataRoot(options: GlobalOptions) {
  return resolve(options.dataDir ?? process.env.OWNHOST_DATA_DIR ?? join(homedir(), 'ownhost'))
}

export function remoteUrl(value: string) {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new CliError('Specify an absolute HTTP or HTTPS admin URL.')
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/'
  ) {
    throw new CliError(
      'Specify an HTTP or HTTPS origin without credentials, a path, query or fragment.',
    )
  }
  return url.origin
}

function profileName(name: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(name)) throw new CliError('Invalid profile name.')
  return name
}

function missing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
}
function verifyOwner(info: { mode: number; uid: number }) {
  if ((info.mode & 0o077) !== 0 || (process.getuid && info.uid !== process.getuid())) {
    throw new CliError('CLI profile files and directory must be owner-only.')
  }
}

export function profiles(
  root = resolve(
    process.env.OWNHOST_CONFIG_DIR ??
      join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'ownhost'),
  ),
) {
  const filename = (name: string) => `profile-${profileName(name)}.json`

  async function directory(create = false) {
    if (create) await mkdir(root, { recursive: true, mode: 0o700 })
    try {
      const info = await lstat(root)
      if (!info.isDirectory()) throw new CliError('CLI profile directory must not be a symlink.')
      verifyOwner(info)
      return true
    } catch (error) {
      if (!missing(error)) throw error
      return false
    }
  }

  async function read(name: string) {
    if (!(await directory())) return undefined
    try {
      const handle = await open(
        join(root, name),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      )
      try {
        const info = await handle.stat()
        verifyOwner(info)
        if (!info.isFile() || info.size > 65536) throw new CliError('Invalid CLI profile file.')
        return await handle.readFile('utf8')
      } finally {
        await handle.close()
      }
    } catch (error) {
      if (!missing(error)) throw error
      return undefined
    }
  }

  async function save(name: string, content: string) {
    await directory(true)
    const staging = await mkdtemp(join(root, '.write-'))
    const temp = join(staging, 'content')
    try {
      await writeFile(temp, content, { mode: 0o600, flag: 'wx' })
      await rename(temp, join(root, name))
    } finally {
      await rm(staging, { recursive: true, force: true })
    }
  }

  async function get(name: string): Promise<Profile | undefined> {
    const text = await read(filename(name))
    if (text === undefined) return undefined
    let value: Profile
    try {
      value = JSON.parse(text)
    } catch {
      throw new CliError('Invalid CLI profile file.')
    }
    if (typeof value?.url !== 'string' || typeof value.token !== 'string' || !value.token)
      throw new CliError('Invalid CLI profile file.')
    return { url: remoteUrl(value.url), token: value.token }
  }

  const selected = async () => {
    const name = (await read('default'))?.trim()
    return name === undefined || name === '-' ? undefined : profileName(name)
  }
  return {
    selected,
    get,
    validate: profileName,
    local: () => save('default', '-\n'),
    save: (name: string, profile: Profile) => save(filename(name), JSON.stringify(profile)),
    async use(name: string) {
      if (!(await get(name))) throw new CliError(`Unknown profile: ${name}`)
      await save('default', name + '\n')
    },
    async remove(name: string) {
      const file = filename(name)
      if (!(await directory())) throw new CliError(`Unknown profile: ${name}`)
      try {
        await unlink(join(root, file))
      } catch (error) {
        if (!missing(error)) throw error
        throw new CliError(`Unknown profile: ${name}`)
      }
    },
    async list() {
      if (!(await directory())) return []
      const active = await selected()
      const entries = await readdir(root)
      const result = []
      for (const entry of entries.sort()) {
        const name = /^profile-([a-zA-Z0-9_-]+)\.json$/.exec(entry)?.[1]
        if (!name) continue
        const profile = await get(name)
        if (profile) result.push({ name, url: profile.url, default: name === active })
      }
      return result
    },
  }
}

export async function connection(
  options: GlobalOptions,
  store: ReturnType<typeof profiles>,
): Promise<Connection> {
  const url = options.url ?? process.env.OWNHOST_URL
  const token = process.env.OWNHOST_TOKEN
  if (url !== undefined || token !== undefined) {
    if (options.profile || options.local)
      throw new CliError('Cannot combine explicit remote credentials with --profile or --local.')
    if (!url || !token)
      throw new CliError('Explicit remote access requires both an admin URL and OWNHOST_TOKEN.')
    if (
      options.url &&
      process.env.OWNHOST_URL &&
      remoteUrl(options.url) !== remoteUrl(process.env.OWNHOST_URL)
    ) {
      throw new CliError(
        '--url conflicts with OWNHOST_URL; refusing to send the token to a different origin.',
      )
    }
    return { url: remoteUrl(url), token }
  }
  if (options.local && options.profile) throw new CliError('Cannot combine --local with --profile.')
  const name = options.local ? undefined : (options.profile ?? (await store.selected()))
  if (name !== undefined) {
    const profile = await store.get(name)
    if (!profile) throw new CliError(`Unknown profile: ${name}`)
    return profile
  }
  return { socket: join(dataRoot(options), 'ownhost.sock') }
}
