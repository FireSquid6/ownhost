import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Plus, RefreshCw, Settings2, Users } from 'lucide-react'
import type { Instance } from '../common/index.ts'
import {
  Confirm,
  Dialog,
  Empty,
  Failure,
  Field,
  Loading,
  onSubmit,
  Panel,
  useQuery,
  useTask,
  useWorkspace,
} from './ui.tsx'

const booleans = new Set(
  (
    'allow-flight allow-nether broadcast-console-to-ops broadcast-rcon-to-ops enable-command-block enable-jmx-monitoring ' +
    'enable-query enable-rcon enable-status enforce-secure-profile enforce-whitelist force-gamemode generate-structures hardcore hide-online-players ' +
    'online-mode prevent-proxy-connections pvp require-resource-pack spawn-animals spawn-monsters spawn-npcs sync-chunk-writes use-native-transport white-list'
  ).split(' '),
)
const choices: Record<string, string[]> = Object.assign(Object.create(null), {
  difficulty: ['peaceful', 'easy', 'normal', 'hard'],
  gamemode: ['survival', 'creative', 'adventure', 'spectator'],
})
const integerRanges = new Map<string, [number, number]>([
  ['max-players', [0, 2147483647]],
  ['view-distance', [3, 32]],
  ['simulation-distance', [3, 32]],
  ['max-world-size', [1, 29999984]],
  ['spawn-protection', [0, 2147483647]],
  ['op-permission-level', [1, 4]],
  ['function-permission-level', [1, 4]],
  ['player-idle-timeout', [0, 2147483647]],
  ['query.port', [1, 65535]],
  ['rcon.port', [1, 65535]],
  ['network-compression-threshold', [-1, 2147483647]],
])
const descriptions = new Map([
  ['white-list', 'Restrict connections to the whitelist.'],
  ['enforce-whitelist', 'Kick players removed from the enforced whitelist when it is reloaded.'],
  ['online-mode', 'Require authenticated Minecraft accounts.'],
  ['motd', 'Description in the multiplayer server list.'],
  ['max-players', 'Maximum simultaneous players.'],
  ['view-distance', 'Chunk radius sent to players.'],
  ['simulation-distance', 'Chunk radius in which entities and blocks tick.'],
  ['difficulty', 'Default world difficulty.'],
  ['gamemode', 'Default mode for players.'],
  ['pvp', 'Allow players to damage each other.'],
])

export function PropertiesPanel({ server }: { server: Instance }) {
  const id = server.id
  const query = useQuery('properties.get', { id })
  const [selected, setSelected] = useState<string>()
  const [filter, setFilter] = useState('')
  const properties = query.data
  const managed = {
    'server-ip': server.config.minecraft.bind,
    'server-port': String(server.config.minecraft.port),
  }
  const entries = properties
    ? [...new Set([...Object.keys(properties), ...descriptions.keys(), ...Object.keys(managed)])]
        .sort()
        .filter((key) => key.includes(filter.trim().toLowerCase()))
    : []
  return (
    <Panel
      title="Server properties"
      icon={<Settings2 />}
      action={
        <button onClick={() => setSelected('')}>
          <Plus /> Add property
        </button>
      }
    >
      <div className="panel-body stack">
        <p className="subtle">
          These values are saved on disk. Restart Minecraft to load changes. Ownhost enforces the managed port
          and bind address at startup.
        </p>
        <div className="toolbar">
          <input
            type="search"
            aria-label="Filter properties"
            placeholder="Filter properties…"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          <Link className="button" to="/server/$id" params={{ id }} search={{ tab: 'files', path: 'data' }}>
            Open raw file in Files
          </Link>
        </div>
        <Failure>{query.error}</Failure>
        {!properties && !query.error && <Loading />}
      </div>
      {!!entries.length && (
        <ul className="flat-list property-list">
          {entries.map((key) => (
            <li key={key}>
              <div>
                <code>{key}</code>
                <small className="block">{descriptions.get(key)}</small>
              </div>
              <div className="toolbar">
                {Object.hasOwn(managed, key) ? (
                  <>
                    <code>{managed[key as keyof typeof managed]}</code>
                    <small>Managed</small>
                  </>
                ) : (
                  <>
                    <code>{Object.hasOwn(properties!, key) ? properties![key] : 'Not set'}</code>
                    <button onClick={() => setSelected(key)} aria-label={`Edit ${key}`}>
                      Edit
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {properties && !entries.length && <Empty>No matching properties.</Empty>}
      {selected !== undefined && properties && (
        <PropertyDialog
          id={id}
          name={selected}
          properties={properties}
          onClose={() => setSelected(undefined)}
          reload={query.reload}
        />
      )}
    </Panel>
  )
}

function PropertyDialog({
  id,
  name,
  properties,
  onClose,
  reload,
}: {
  id: string
  name: string
  properties: Record<string, string>
  onClose: () => void
  reload: () => void
}) {
  const { client } = useWorkspace()
  const task = useTask()
  const [key, setKey] = useState(name)
  const initial = Object.hasOwn(properties, key) ? properties[key] : undefined
  const options = booleans.has(key) ? ['true', 'false'] : choices[key]
  const range = integerRanges.get(key)
  return (
    <Dialog title={name ? `Edit ${name}` : 'Set a property'} onClose={onClose} busy={task.pending}>
      <form
        className="stack"
        onSubmit={(event) => {
          const data = onSubmit(event)
          void task.run(async () => {
            const current = (await client.call('properties.get', { id })) as Record<string, string>
            if ((Object.hasOwn(current, key) ? current[key] : undefined) !== initial)
              throw new Error(
                'This property changed on disk. Close the editor and refresh before editing again.',
              )
            await client.call('properties.set', { id, key, value: String(data.get('value') ?? '') })
            reload()
            onClose()
          }, 'Property saved; restart Minecraft to apply.')
        }}
      >
        {!name && (
          <Field label="Property key">
            <input required value={key} onChange={(event) => setKey(event.target.value.trim())} />
          </Field>
        )}
        {descriptions.has(key) && <p className="subtle">{descriptions.get(key)}</p>}
        <Field label="Value">
          {options ? (
            <select key={key} name="value" defaultValue={initial} required>
              {options.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          ) : (
            <input
              key={key}
              name="value"
              defaultValue={initial ?? ''}
              type={range ? 'number' : 'text'}
              min={range?.[0]}
              max={range?.[1]}
              required={!!range}
            />
          )}
        </Field>
        <Failure>{task.error}</Failure>
        <button className="primary" disabled={task.pending}>
          Save property
        </button>
      </form>
    </Dialog>
  )
}

const listNames = {
  whitelist: 'Whitelist',
  ops: 'Operators',
  'banned-players': 'Player bans',
  'banned-ips': 'IP bans',
}
type List = keyof typeof listNames
type Player = import('../common').Player
const playerKey = (entry: Player) => entry.uuid ?? entry.ip ?? ''

export function PlayersPanel({ server }: { server: Instance }) {
  const [list, setList] = useState<List>('whitelist')
  return (
    <Panel
      title="Player lists"
      icon={<Users />}
      action={
        <select
          aria-label="Player list"
          value={list}
          onChange={(event) => setList(event.target.value as List)}
        >
          {Object.entries(listNames).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      }
    >
      <div className="panel-body">
        <p className="subtle">
          Edits are saved to Minecraft’s list files. Running Minecraft may not have loaded them, and can write
          its own changes. Restart to load the saved lists.
        </p>
      </div>
      <PlayerList key={list} id={server.id} list={list} />
    </Panel>
  )
}

async function ensurePlayer(
  client: ReturnType<typeof useWorkspace>['client'],
  id: string,
  list: List,
  entry: Player,
) {
  const latest = (await client.call('players.list', { id, list })) as Player[]
  if (
    JSON.stringify(latest.find((player) => playerKey(player) === playerKey(entry))) !== JSON.stringify(entry)
  ) {
    throw new Error('This entry changed on disk. Refresh the list before making changes.')
  }
}

function PlayerList({ id, list }: { id: string; list: List }) {
  const { client } = useWorkspace()
  const query = useQuery('players.list', { id, list })
  const [edit, setEdit] = useState<Player | 'new'>()
  const [remove, setRemove] = useState<Player>()
  return (
    <>
      <div className="panel-body toolbar">
        <button onClick={() => setEdit('new')}>
          <Plus /> Add entry
        </button>
        <button className="icon-button" aria-label="Refresh player list" onClick={query.reload}>
          <RefreshCw />
        </button>
      </div>
      <Failure>{query.error}</Failure>
      {!query.data && !query.error && <Loading />}
      {query.data?.length === 0 && <Empty>No entries in {listNames[list].toLowerCase()}.</Empty>}
      {!!query.data?.length && (
        <ul className="flat-list">
          {query.data.map((entry) => (
            <li key={playerKey(entry)}>
              <div>
                <strong>{entry.name ?? entry.ip}</strong>
                <small className="block">{entry.uuid ?? entry.reason}</small>
                {entry.level && (
                  <small>
                    Operator level {entry.level}
                    {entry.bypassesPlayerLimit ? ' · bypasses player limit' : ''}
                  </small>
                )}
                {entry.expires && (
                  <small className="block">
                    Expires: {entry.expires}
                    {entry.name && entry.reason ? ` · ${entry.reason}` : ''}
                  </small>
                )}
              </div>
              <div className="toolbar">
                <button onClick={() => setEdit(entry)}>Edit</button>
                <button onClick={() => setRemove(entry)}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {edit && (
        <PlayerDialog
          id={id}
          list={list}
          entry={edit === 'new' ? undefined : edit}
          onClose={() => setEdit(undefined)}
          reload={query.reload}
        />
      )}
      {remove && (
        <Confirm
          title={`Remove ${remove.name ?? remove.ip}?`}
          description={`Remove this entry from ${listNames[list].toLowerCase()} on disk.`}
          label="Remove"
          onClose={() => setRemove(undefined)}
          action={async () => {
            await ensurePlayer(client, id, list, remove)
            await client.call('players.remove', { id, list, key: playerKey(remove) })
            query.reload()
          }}
        />
      )}
    </>
  )
}

function PlayerDialog({
  id,
  list,
  entry,
  onClose,
  reload,
}: {
  id: string
  list: List
  entry?: Player
  onClose: () => void
  reload: () => void
}) {
  const { client } = useWorkspace()
  const task = useTask()
  const ban = list.startsWith('banned-')
  return (
    <Dialog title={entry ? 'Edit list entry' : 'Add list entry'} onClose={onClose} busy={task.pending}>
      <form
        className="stack"
        onSubmit={(event) => {
          const data = onSubmit(event)
          const values = Object.fromEntries([...data.entries()].filter(([, value]) => value !== ''))
          void task.run(async () => {
            if (entry) await ensurePlayer(client, id, list, entry)
            await client.call(entry ? 'players.edit' : 'players.add', {
              id,
              list,
              ...(entry && { key: playerKey(entry) }),
              entry: {
                ...values,
                ...(list === 'ops' && {
                  level: Number(data.get('level')),
                  bypassesPlayerLimit: data.has('bypass'),
                }),
                ...(ban && {
                  reason: String(data.get('reason') || 'Banned by an operator.'),
                  expires: String(data.get('expires') || 'forever'),
                }),
              },
            })
            reload()
            onClose()
          }, 'Player list saved on disk.')
        }}
      >
        {list === 'banned-ips' ? (
          <Field label="IPv4 or IPv6 address">
            <input name="ip" defaultValue={entry?.ip} required />
          </Field>
        ) : (
          <>
            <Field label="Minecraft username">
              <input
                name="name"
                autoComplete="off"
                defaultValue={entry?.name}
                pattern="[a-zA-Z0-9_]{1,16}"
                required
              />
            </Field>
            <Field label="Player UUID">
              <input
                name="uuid"
                autoComplete="off"
                defaultValue={entry?.uuid}
                pattern="[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
                required
              />
            </Field>
            <small>
              Use the account UUID for online mode or the server’s offline UUID for this exact username. These
              identities are not interchangeable.
            </small>
          </>
        )}
        {list === 'ops' && (
          <>
            <Field label="Operator level">
              <input name="level" type="number" min="1" max="4" defaultValue={entry?.level ?? 4} required />
            </Field>
            <label className="check">
              <input type="checkbox" name="bypass" value="" defaultChecked={entry?.bypassesPlayerLimit} />{' '}
              Bypass player limit
            </label>
          </>
        )}
        {ban && (
          <>
            <Field label="Reason">
              <input name="reason" defaultValue={entry?.reason} />
            </Field>
            <Field label="Expiration (forever or YYYY-MM-DD HH:mm:ss ±HHMM)">
              <input name="expires" defaultValue={entry?.expires ?? 'forever'} required />
            </Field>
          </>
        )}
        <Failure>{task.error}</Failure>
        <button className="primary" disabled={task.pending}>
          Save entry
        </button>
      </form>
    </Dialog>
  )
}
