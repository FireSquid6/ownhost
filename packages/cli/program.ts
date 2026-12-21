import { Argument, Command, CommanderError, InvalidArgumentError, Option } from 'commander'
import { version } from '../../package.json'
import type { Action, Args, Client, EventRecord, JobAction, Software } from '../common/index'
import { message, softwareSchema } from '../common/index'
import {
  CliError,
  confirm,
  download,
  interruption,
  mapping,
  output,
  question,
  readText,
  setField,
  uploadBody,
  yaml,
} from './io'
import { logs, reportJob, snapshots } from './live'
import { proxyTls } from './proxy-tls'
import { connection, dataRoot, profiles, remoteUrl, type Connection, type GlobalOptions } from './profiles'

interface Options extends GlobalOptions {
  acceptEula?: boolean
  check?: boolean
  code?: string
  config?: string
  destination?: string
  detach?: boolean
  email?: string
  extract?: boolean
  file?: string
  follow?: boolean
  host?: string
  domain?: string
  hostname?: string
  list?: string
  memoryMb?: number
  minecraft?: string
  name?: string
  newId?: string
  output?: string
  passwordFile?: string
  port?: number
  project?: string
  snapshot?: string
  template?: boolean | string
  update?: boolean
  upload?: string
  version?: string
  yes?: boolean
}
export interface Dependencies {
  client: (options: Connection) => Client
  init: (root: string, email: string, password: string, accepted: boolean) => Promise<void>
  runtime: (root: string) => Promise<{ stop(): Promise<void> }>
  proxy: (config: string) => Promise<unknown>
}
interface Context {
  options: Options
  api: () => Promise<Client>
  send: (action: Action, args?: Args) => Promise<void>
  print: (value: unknown) => void
}

function number(value: string) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) <= 0) {
    throw new InvalidArgumentError('Expected a positive integer.')
  }
  return Number(value)
}

const yes = (cmd: Command) => cmd.option('--yes', 'Confirm the operation')
const follow = (cmd: Command) => cmd.option('--follow', 'Stream live changes')
const detach = (cmd: Command) => cmd.option('--detach', 'Return the job without waiting')
const templateTarget = (cmd: Command) => cmd.option('--template', 'Target a template rather than a server')
const templateArg = (options: Options) => (options.template === true ? true : undefined)
const file = (cmd: Command) => cmd.requiredOption('-f, --file <path>', 'YAML file, or - for stdin')
const passwordFile = (cmd: Command) =>
  cmd.option('--password-file <path>', 'Read password from a file or - for stdin')
const playerList = () =>
  new Option('--list <list>', 'Minecraft player list')
    .choices(['whitelist', 'ops', 'banned-players', 'banned-ips'])
    .makeOptionMandatory()
const EULA = 'https://aka.ms/MinecraftEULA'

async function password(options: Options) {
  const value =
    options.passwordFile === undefined
      ? await question('Password: ', !!options.json, true)
      : (await readText(options.passwordFile)).replace(/\r?\n$/, '')
  if (!value) throw new CliError('Password is required.')
  return value
}

async function yamlFile(path: string) {
  return mapping(yaml(await readText(path)))
}

async function runRuntime(start: Dependencies['runtime'], root: string) {
  const interrupt = interruption()
  try {
    const runtime = await start(root)
    console.error(`Ownhost runtime ready: ${root}`)
    if (!interrupt.signal.aborted) {
      await new Promise<void>((resolve) =>
        interrupt.signal.addEventListener('abort', () => resolve(), { once: true }),
      )
    }
    await runtime.stop()
  } finally {
    interrupt.close()
  }
}

export function program(deps: Dependencies) {
  const root = new Command('ownhost')
    .addHelpText('after', '\n  -V, --version  Print the Ownhost version')
    .description('Ownhost runtime, relay and administration')
    .option('--json', 'JSON results and errors; JSON Lines for streams')
    .option('--data-dir <path>', 'Local installation root (default: ~/ownhost)')
    .option('--profile <name>', 'Use a specific stored profile')
    .option('--local', 'Use the owner-only Unix socket instead of a stored profile')
    .option('--url <origin>', 'Admin origin for login or use with OWNHOST_TOKEN')
    .exitOverride()
    .configureOutput({ writeErr: () => {} })
  const store = profiles()

  function bind<Positionals extends string[]>(
    cmd: Command,
    action: (context: Context, ...args: Positionals) => Promise<void>,
  ) {
    cmd.action(async () => {
      const options = cmd.optsWithGlobals<Options>()
      let client: Promise<Client> | undefined
      const api = () => (client ??= connection(options, store).then(deps.client))
      const print = (value: unknown) => output(value, !!options.json)
      const send = async (action: Action, args?: Args) => print(await (await api()).call(action, args))
      await action({ options, api, send, print }, ...(cmd.processedArgs as Positionals))
    })
  }

  const init = root
    .command('init')
    .description(`Initialize one installation. Minecraft EULA: ${EULA}`)
    .option('--email <email>', 'First administrator email')
    .option('--accept-eula', 'Explicitly accept the Minecraft EULA')
  bind(passwordFile(init), async ({ options, print }) => {
    if (!options.acceptEula) {
      if (options.json || !process.stdin.isTTY || !process.stderr.isTTY)
        throw new CliError(`Read ${EULA} and pass --accept-eula to accept.`)
      await confirm(false, false, `Accept the Minecraft EULA (${EULA})?`)
    }
    const email = options.email ?? (await question('First administrator email: ', !!options.json))
    const dir = dataRoot(options)
    await deps.init(dir, email, await password(options), true)
    print({ dataDir: dir })
  })
  bind(root.command('runtime').description('Run the local Ownhost installation'), async ({ options }) => {
    await runRuntime(deps.runtime, dataRoot(options))
  })
  const proxy = root
    .command('proxy')
    .description('Run or pair a public reverse-tunnel relay')
    .option('--config <path>', 'Run the relay with this YAML file')
  bind(proxy, async ({ options }) => {
    if (!options.config) throw new CliError('Running the relay requires --config <path>.')
    await deps.proxy(options.config)
    console.error('Ownhost proxy ready')
  })
  bind(
    proxy
      .command('prepare')
      .description('Generate a VPS installation command at home')
      .requiredOption('--host <host>', 'VPS hostname or public IPv4 address')
      .requiredOption('--domain <domain>', 'Base domain for the public routes'),
    async ({ api, options, print }) => {
      const result = await (await api()).call('proxy.prepare', { host: options.host, domain: options.domain })
      if (options.json) print(result)
      else console.log(result.command)
    },
  )
  bind(
    proxy
      .command('pair <pairing>')
      .description('Replace the home proxy settings from a trusted VPS pairing line'),
    async ({ send }, pairing) => send('proxy.pair', { pairing }),
  )

  bind(
    proxy
      .command('tls')
      .description('Issue or renew a wildcard certificate at home with lego v5 (--local only)')
      .requiredOption('--dns <provider>', 'lego DNS-01 provider code')
      .requiredOption('--email <address>', 'ACME account contact')
      .requiredOption('--credentials <file>', 'Private lego provider environment file on the home machine')
      .option('--accept-tos', 'Accept the Let’s Encrypt terms of service'),
    async ({ api, options, print }) => print(await proxyTls(await api(), options)),
  )

  const login = root
    .command('login')
    .description('Sign in or register and securely save a CLI profile')
    .option('--email <email>', 'Administrator email')
    .option('--code <code>', 'Single-use administrator join code')
  bind(passwordFile(login), async ({ options, print }) => {
    if (options.local) throw new CliError('Login requires a remote HTTP(S) origin, not --local.')
    const name = store.validate(options.profile ?? (await store.selected()) ?? 'default')
    const origin = options.url ?? process.env.OWNHOST_URL ?? (await store.get(name))?.url
    if (!origin) throw new CliError('Login requires --url or OWNHOST_URL.')
    const url = remoteUrl(origin)
    if (url.startsWith('http:') && !options.json)
      process.stderr.write('Warning: HTTP exposes passwords and tokens in transit.\n')
    const email = options.email ?? (await question('Email: ', !!options.json))
    const { token } = await deps.client({ url }).login(email, await password(options), options.code)
    if (!token) throw new Error('Runtime did not issue a CLI session.')
    await store.save(name, { url, token })
    if (!options.profile) await store.use(name)
    print({ profile: name, url })
  })
  bind(
    root.command('logout').description('Revoke your stored CLI session and forget the profile'),
    async ({ options, api, print }) => {
      if (
        options.local ||
        options.url !== undefined ||
        process.env.OWNHOST_URL !== undefined ||
        process.env.OWNHOST_TOKEN !== undefined
      ) {
        throw new CliError('Logout requires a stored profile, not explicit credentials or --local.')
      }
      const name = options.profile ?? (await store.selected())
      if (!name || !(await store.get(name))) throw new CliError('No stored profile to log out.')
      await (await api()).call('sessions.revoke', { id: 'current' })
      await store.remove(name)
      print({ profile: name, revoked: true })
    },
  )

  const profileGroup = root
    .command('profiles')
    .alias('profile')
    .description('Manage locally stored CLI profiles')
  bind(profileGroup.command('list').description('List stored profiles without tokens'), async ({ print }) =>
    print(await store.list()),
  )
  bind(
    profileGroup.command('use <name>').description('Select the default stored profile'),
    async ({ print }, name) => {
      await store.use(name)
      print({ profile: name })
    },
  )
  bind(profileGroup.command('local').description('Use the local socket by default'), async ({ print }) => {
    await store.local()
    print({ local: true })
  })
  bind(
    yes(profileGroup.command('remove <name>').description('Forget a profile without revoking its session')),
    async ({ options, print }, name) => {
      await confirm(options.yes, !!options.json, `Forget profile ${name}?`)
      await store.remove(name)
      print({ profile: name, removed: true })
    },
  )

  bind(
    follow(
      root
        .command('status')
        .alias('overview')
        .description('Show host telemetry, runtime state, jobs and upcoming backups'),
    ),
    async ({ api, options, print }) => {
      await snapshots(await api(), print, !!options.follow)
    },
  )
  const events = root.command('events').description('Read runtime activity')
  bind(
    follow(events.command('list').description('List recent events or stream them one per line')),
    async ({ api, options, print }) => {
      let last: number | undefined
      await snapshots(
        await api(),
        (snapshot) => {
          if (!options.follow) return print(snapshot.events)
          const fresh: EventRecord[] = snapshot.events.filter(
            (event) => last === undefined || event.id > last,
          )
          for (const event of fresh.sort((first, second) => first.id - second.id)) {
            print(event)
            last = event.id
          }
        },
        !!options.follow,
      )
    },
  )

  function configuration(group: Command, resource: 'config' | 'servers' | 'templates') {
    const target = resource === 'config' ? '' : ' <id>'
    const args = (id: string | undefined) => (id === undefined ? {} : { id })
    for (const verb of ['get', 'export']) {
      bind(
        group
          .command(verb + target)
          .description(
            verb === 'get' ? 'Inspect current YAML configuration' : 'Export current configuration as YAML',
          ),
        async ({ send }, id?: string) => send(`${resource}.get`, args(id)),
      )
    }
    bind(
      file(group.command('apply' + target).description('Validate and replace the YAML configuration')),
      async ({ options, send }, id?: string) => {
        await send(`${resource}.apply`, { ...args(id), config: await yamlFile(options.file!) })
      },
    )
    bind(
      group
        .command('set' + target + ' <field> <value>')
        .description('Set one dot-delimited configuration field (value is YAML)'),
      async ({ api, send }, ...positionals) => {
        const id = target ? positionals.shift() : undefined
        const [key, value] = positionals
        const config = await (await api()).call(`${resource}.get`, args(id))
        await send(`${resource}.apply`, { ...args(id), config: setField(config, key, yaml(value)) })
      },
    )
  }
  configuration(root.command('config').description('Read and change global YAML settings'), 'config')
  const servers = root.command('servers').description('Manage Minecraft servers')
  const templates = root.command('templates').description('Manage server templates')
  for (const [group, resource] of [
    [servers, 'servers'],
    [templates, 'templates'],
  ] as const) {
    configuration(group, resource)
    bind(group.command('list').description(`List ${resource}`), async ({ api, print }) =>
      print((await (await api()).overview())[resource]),
    )
    bind(
      yes(
        group
          .command('delete <id>')
          .description(`Permanently delete a ${resource === 'servers' ? 'server' : 'template'}`),
      ),
      async ({ options, send }, id) => {
        await confirm(options.yes, !!options.json, `Delete ${id}?`)
        await send(`${resource}.delete`, { id, yes: true })
      },
    )
  }
  bind(
    servers
      .command('create <id>')
      .description('Create an empty server or copy a template')
      .option('--template <id>', 'Template to copy')
      .option('--name <name>', 'Display name')
      .option('--memory-mb <mb>', 'Maximum Java heap in MiB', number)
      .option('--hostname <label>', 'Public Minecraft hostname label')
      .option('--port <port>', 'Manual local port', number),
    async ({ options, send }, id) => {
      const { template, name, memoryMb, hostname, port } = options
      await send('servers.create', { id, template, name, memoryMB: memoryMb, hostname, port })
    },
  )
  bind(
    templates
      .command('create <id>')
      .description('Create an empty template')
      .option('-f, --file <path>', 'Optional initial YAML defaults, or - for stdin'),
    async ({ options, send }, id) =>
      send('templates.create', { id, config: options.file ? await yamlFile(options.file) : undefined }),
  )

  async function startJob(context: Context, action: JobAction, args: Args) {
    const client = await context.api()
    await reportJob(client, await client.call(action, args), !!context.options.json, context.options.detach)
  }
  for (const action of ['start', 'stop', 'restart'] as const) {
    bind(
      detach(servers.command(`${action} <id>`).description(`${action} a Minecraft server`)),
      (context, id) => startJob(context, `servers.${action}`, { id }),
    )
  }
  const java = root.command('java').description('Manage shared Java installations')
  bind(
    java
      .command('list')
      .description('List installed Java versions and users')
      .option('--check', 'Check for available updates'),
    ({ send, options }) => send('java.list', { check: options.check }),
  )
  bind(
    detach(
      java
        .command('install <major>')
        .description('Install a Java major')
        .option('--update', 'Update an installed major'),
    ),
    (context, value) =>
      startJob(context, 'java.install', { major: number(value), update: context.options.update }),
  )
  bind(
    yes(java.command('remove <major>').description('Remove an unused Java major')),
    async ({ options, send }, value) => {
      const major = number(value)
      await confirm(options.yes, !!options.json, `Remove Java ${major}?`)
      await send('java.remove', { major })
    },
  )

  const cache = root.command('cache').description('Manage the shared download cache')
  bind(cache.command('info').description('Show cache size and file count'), ({ send }) => send('cache.info'))
  bind(
    yes(cache.command('clear').description('Clear the shared download cache')),
    async ({ options, send }) => {
      await confirm(options.yes, !!options.json, 'Clear the shared download cache?')
      await send('cache.clear')
    },
  )

  const modrinth = root.command('modrinth').description('Discover Modrinth modpacks')
  bind(
    modrinth.command('search [query]').description('Search modpacks, or browse popular packs'),
    ({ send }, query = '') => send('modrinth.search', { query }),
  )
  const software = root.command('software').description('Install Minecraft server software')
  bind(
    detach(
      templateTarget(
        software
          .command('install <id>')
          .description('Install into an empty server or template')
          .addArgument(
            new Argument('<type>', 'Server distribution').choices(softwareSchema.shape.type.options),
          )
          .option('--minecraft <version>', 'Minecraft version (required except for Modrinth)')
          .option('--version <version>', 'Loader version, build or Modrinth version ID')
          .option('--project <slug-or-url>', 'Modrinth project slug, ID or URL')
          .option('-f, --file <path>', 'Already uploaded .mrpack path outside data/')
          .option('--upload <path>', 'Local .mrpack to upload, or - for stdin'),
      ),
    ),
    async (context, id, type: Software['type']) => {
      const { options } = context
      const { minecraft, version, project, file, upload } = options
      const sources = [project, file, upload].filter((source) => source !== undefined)
      if (type === 'modrinth' && sources.length !== 1)
        throw new CliError('Choose exactly one of --project, --file or --upload for Modrinth.')
      if (type !== 'modrinth' && sources.length)
        throw new CliError('--project, --file and --upload are only for Modrinth.')
      if (type !== 'modrinth' && !minecraft) throw new CliError('--minecraft is required for this software.')
      const target = { id, template: templateArg(options) }
      const uploadPath = upload === undefined ? undefined : `install-${crypto.randomUUID()}.mrpack`
      const spec = softwareSchema.safeParse({
        type,
        minecraftVersion: minecraft,
        version,
        project,
        file: uploadPath ?? file,
      })
      if (!spec.success) throw new CliError(`Invalid software options: ${spec.error.issues[0].message}`)
      if (upload !== undefined) {
        const body = await uploadBody(upload)
        if (!options.json) process.stderr.write(`Uploading Modrinth pack to ${id}: ${uploadPath}\n`)
        await (await context.api()).upload({ ...target, path: uploadPath }, body)
      }
      await startJob(context, 'software.install', { ...target, software: spec.data })
    },
  )

  const jobs = root.command('jobs').description('Inspect and cancel persistent jobs')
  bind(jobs.command('list').description('List retained jobs'), async ({ api, print }) =>
    print((await (await api()).overview()).jobs),
  )
  for (const action of ['get', 'cancel'] as const) {
    bind(jobs.command(`${action} <id>`).description(`${action} a job`), ({ send }, id) =>
      send(`jobs.${action}`, { id }),
    )
  }
  bind(
    follow(jobs.command('wait <id>').description('Wait for a job and report the terminal result')),
    async ({ api, options }, id) => reportJob(await api(), id, !!options.json, false, options.follow),
  )

  bind(
    root.command('exec <id> <command>').description('Deliver one command to a Minecraft server’s stdin'),
    ({ send }, id, command) => send('console.send', { id, command }),
  )
  bind(
    follow(root.command('logs <id>').description('Replay recent console logs and optionally follow')),
    async ({ api, options }, id) => {
      await logs(await api(), id, !!options.json, !!options.follow)
    },
  )
  bind(
    root.command('console <id>').description('Follow console logs and forward each stdin line to Minecraft'),
    async ({ api, options }, id) => {
      await logs(await api(), id, !!options.json, true, true)
    },
  )

  const users = root.command('users').description('Administer administrator accounts')
  const sessions = root.command('sessions').description('Inspect and revoke administrator sessions')
  const tokens = root.command('tokens').description('Manage named API tokens')
  for (const [group, resource] of [
    [users, 'users'],
    [sessions, 'sessions'],
    [tokens, 'tokens'],
  ] as const) {
    bind(group.command('list').description(`List ${resource}`), ({ send }) => send(`${resource}.list`))
  }
  bind(users.command('invite').description('Create a single-use administrator join code'), ({ send }) =>
    send('users.invite'),
  )
  bind(
    passwordFile(
      users.command('reset <id>').description('Set an administrator password and revoke sessions'),
    ),
    async ({ send, options }, id) => {
      await send('users.reset', { id, password: await password(options) })
    },
  )
  bind(
    yes(users.command('delete <id>').description('Delete an administrator account')),
    async ({ options, send }, id) => {
      await confirm(options.yes, !!options.json, `Delete account ${id}?`)
      await send('users.delete', { id, yes: true })
    },
  )
  bind(
    tokens.command('create <name>').description('Issue an API token (shown only once)'),
    ({ send }, name) => send('tokens.create', { name }),
  )
  for (const [group, resource] of [
    [sessions, 'sessions'],
    [tokens, 'tokens'],
  ] as const) {
    bind(
      yes(group.command('revoke <id>').description('Revoke a credential')),
      async ({ options, send }, id) => {
        await confirm(options.yes, !!options.json, `Revoke ${id}?`)
        await send(`${resource}.revoke`, { id })
      },
    )
  }

  const files = root.command('files').description('Manage files in a server or template')
  bind(
    templateTarget(
      files.command('list <id> [path]').description('List a directory, defaulting to the resource root'),
    ),
    ({ options, send }, id, path = '') => send('files.list', { id, template: templateArg(options), path }),
  )
  bind(
    templateTarget(files.command('mkdir <id> <path>').description('Create a directory')),
    ({ options, send }, id, path) => send('files.mkdir', { id, template: templateArg(options), path }),
  )
  bind(
    yes(templateTarget(files.command('delete <id> <path>').description('Delete a scoped file or directory'))),
    async ({ options, send }, id, path) => {
      await confirm(options.yes, !!options.json, `Delete ${path} from ${id}?`)
      await send('files.delete', { id, template: templateArg(options), path, yes: true })
    },
  )
  for (const action of ['move', 'copy', 'compress', 'extract'] as const) {
    const cmd = files
      .command(`${action} <id> <path> <dest>`)
      .description(`${action} scoped files or directories`)
    if (action === 'move') cmd.alias('rename')
    bind(templateTarget(cmd), ({ options, send }, id, path, dest) =>
      send(`files.${action}`, { id, template: templateArg(options), path, dest }),
    )
  }
  const to = (cmd: Command) => cmd.option('-o, --output <path>', 'Write to a file instead of stdout', '-')
  async function receive({ options, api, print }: Context, args: Args) {
    const path = options.output ?? '-'
    if (options.json && path === '-') throw new CliError('Use --output <file> when downloading with --json.')
    await download(await (await api()).download(args), path)
    if (path !== '-') print({ path })
  }
  bind(
    to(
      templateTarget(
        files
          .command('download <id> [path]')
          .alias('get')
          .description('Download a file or a directory tar.gz (default: resource root)'),
      ),
    ),
    (context, id, path = '') => receive(context, { id, template: templateArg(context.options), path }),
  )
  bind(
    templateTarget(
      files
        .command('upload <id> <path> <source>')
        .alias('put')
        .description('Upload a file, or read - from stdin')
        .option('--extract', 'Extract a tar.gz directory archive at the destination'),
    ),
    async ({ options, api, print }, id, path, source) => {
      const client = await api()
      await client.upload(
        { id, template: templateArg(options), path, extract: options.extract },
        await uploadBody(source),
      )
      print({ path })
    },
  )

  const props = root
    .command('properties')
    .description('Manage saved Minecraft server.properties (restart may be required)')
  bind(props.command('get <id>').description('Read saved properties'), ({ send }, id) =>
    send('properties.get', { id }),
  )
  bind(
    props.command('set <id> <key> <value>').description('Set a saved property'),
    ({ send }, id, key, value) => send('properties.set', { id, key, value }),
  )
  const players = root.command('players').description('Manage saved Minecraft player and IP lists')
  const playerOptions = (cmd: Command) => cmd.addOption(playerList())
  bind(
    playerOptions(players.command('list <id>').description('Read a saved player list')),
    ({ send, options }, id) => send('players.list', { id, list: options.list }),
  )
  for (const action of ['add', 'edit'] as const) {
    const cmd = file(
      playerOptions(
        players
          .command(`${action} <id>${action === 'edit' ? ' <key>' : ''}`)
          .description(`${action} a saved player list entry from a YAML or JSON object`),
      ),
    )
    bind(cmd, async ({ options, send }, id, key?: string) =>
      send(`players.${action}`, { id, list: options.list, key, entry: await yamlFile(options.file!) }),
    )
  }
  const removePlayer = playerOptions(
    players.command('remove <id> <key>').description('Remove an entry by UUID or IP'),
  )
  bind(removePlayer, ({ send, options }, id, key) => send('players.remove', { id, list: options.list, key }))

  const backups = root.command('backups').description('Back up and restore Minecraft servers')
  const destination = (cmd: Command) =>
    cmd.option('--destination <id>', 'Limit to one configured destination')
  const requiredDestination = (cmd: Command) =>
    cmd.requiredOption('--destination <id>', 'Configured backup destination')
  bind(
    backups.command('preview <id>').description('Show effective backup include and exclude patterns'),
    ({ send }, id) => send('backups.preview', { id }),
  )
  bind(
    destination(
      backups.command('list <id>').description('List server snapshots from one or all destinations'),
    ),
    ({ options, send }, id) => {
      return send('backups.list', { id, destination: options.destination })
    },
  )
  for (const action of ['create', 'prune'] as const) {
    const cmd = detach(
      destination(
        backups.command(`${action} <id>`).description(`${action} backups in one or all destinations`),
      ),
    )
    if (action === 'prune') yes(cmd)
    bind(cmd, async (context, id) => {
      const { options } = context
      if (action === 'prune')
        await confirm(options.yes, !!options.json, `Prune backups for ${id} using its retention settings?`)
      await startJob(context, `backups.${action}`, { id, destination: options.destination })
    })
  }
  for (const action of ['pin', 'unpin', 'browse'] as const) {
    const signature = `${action} <id> <snapshot>${action === 'browse' ? ' [path]' : ''}`
    bind(
      requiredDestination(backups.command(signature).description(`${action} a snapshot`)),
      ({ options, send }, id, snapshot, path?: string) => {
        return send(`backups.${action}`, { id, snapshot, path, destination: options.destination })
      },
    )
  }
  bind(
    to(
      requiredDestination(
        backups
          .command('download <id> <snapshot> [path]')
          .description('Download a snapshot archive or selected path'),
      ),
    ),
    (context, id, snapshot, path?: string) =>
      receive(context, { id, snapshot, path, destination: context.options.destination }),
  )
  const restore = yes(
    detach(
      requiredDestination(
        backups
          .command('restore <id> <snapshot> [path]')
          .description('Restore a stopped server or clone a snapshot to a new server'),
      ),
    ),
  )
    .option('--new-id <id>', 'Restore as a new server')
    .option('--template <id>', 'Use this template for the new server')
  bind(restore, async (context, id, snapshot, path?: string) => {
    const { options } = context
    if (options.template && !options.newId) throw new CliError('--template requires --new-id.')
    await confirm(
      options.yes,
      !!options.json,
      options.newId ? `Restore ${id} as ${options.newId}?` : `Restore ${id} in place?`,
    )
    await startJob(context, 'backups.restore', {
      id,
      snapshot,
      path,
      destination: options.destination,
      yes: true,
      newId: options.newId,
      template: options.template,
    })
  })
  return root
}

export async function runCli(deps: Dependencies, argv: string[]) {
  // Commander otherwise intercepts `software install --version LOADER` as a global flag.
  if (argv.length === 1 && (argv[0] === '--version' || argv[0] === '-V')) {
    console.log(version)
    return 0
  }
  try {
    await program(deps).parseAsync(argv, { from: 'user' })
    return 0
  } catch (error) {
    if (error instanceof CommanderError && error.exitCode === 0) return 0
    const status = (error as { status?: unknown } | null)?.status
    let code = 1
    if (error instanceof CliError) code = error.code
    else if (error instanceof CommanderError || status === 400 || status === 422) code = 2
    else if (status === 401 || status === 403) code = 3
    const text = message(error).replace(/^error: /, '')
    const json = argv.slice(0, argv.includes('--') ? argv.indexOf('--') : undefined).includes('--json')
    process.stderr.write(
      json ? JSON.stringify({ error: { message: text, code } }) + '\n' : `Error: ${text}\n`,
    )
    return code
  }
}
