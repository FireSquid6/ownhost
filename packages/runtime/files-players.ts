import { isIP } from 'node:net'
import type { Action, Args } from '../common'
import { text } from './files-path'

const lists = ['whitelist', 'ops', 'banned-players', 'banned-ips'] as const
type List = typeof lists[number]
type Entry = Record<string, unknown>
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

export function playerList(args: Args): List {
  const list = lists.find(list => list === args.list)
  if (!list) throw new Error('Invalid player list')
  return list
}

function isEntry(value: unknown): value is Entry {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function playerKey(list: List, entry: Entry): string {
  if (list === 'banned-ips') {
    if (typeof entry.ip !== 'string' || !isIP(entry.ip)) throw new Error('Expected a valid IP address')
    return entry.ip
  }
  if (typeof entry.uuid !== 'string' || !uuid.test(entry.uuid)) {
    throw new Error('An explicit online or offline UUID is required')
  }
  return entry.uuid.toLowerCase()
}

export function readPlayers(bytes: Buffer, list: List): Entry[] {
  let value: unknown
  try {
    value = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new Error(`Invalid JSON in ${list}.json`)
  }
  if (!Array.isArray(value) || !value.every(isEntry)) throw new Error(`Invalid entries in ${list}.json`)
  const keys = value.map(entry => playerKey(list, entry))
  if (keys.length !== new Set(keys).size) throw new Error(`Duplicate entries in ${list}.json`)
  return value
}

function minecraftDate() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ') + ' +0000'
}

function validDate(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const fields = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) [+-]([01]\d|2[0-3])[0-5]\d$/.exec(value)
  if (!fields) return false
  const local = `${fields[1]}T${fields[2]}`
  const date = new Date(local + 'Z')
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 19) === local
}

function validateEntry(list: List, entry: Entry) {
  const key = playerKey(list, entry)
  if (list !== 'banned-ips') {
    if (typeof entry.name !== 'string' || !/^[a-zA-Z0-9_]{1,16}$/.test(entry.name)) {
      throw new Error('Invalid player name')
    }
    entry.uuid = key
  }
  if (list === 'ops') {
    entry.level ??= 4
    entry.bypassesPlayerLimit ??= false
    const level = entry.level
    if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 4) {
      throw new Error('Operator level must be an integer from 1 to 4')
    }
    if (typeof entry.bypassesPlayerLimit !== 'boolean') throw new Error('bypassesPlayerLimit must be boolean')
  }
  if (list === 'banned-ips' || list === 'banned-players') {
    entry.created ??= minecraftDate()
    entry.source ??= 'Ownhost'
    entry.expires ??= 'forever'
    entry.reason ??= 'Banned by an operator.'
    if (!validDate(entry.created) || (entry.expires !== 'forever' && !validDate(entry.expires))) {
      throw new Error('Ban dates must use YYYY-MM-DD HH:mm:ss ±HHMM (or forever for expiration)')
    }
    if (typeof entry.source !== 'string' || typeof entry.reason !== 'string') {
      throw new Error('Invalid ban source or reason')
    }
  }
  return key
}

export function updatePlayers(entries: Entry[], list: List, action: Action, args: Args) {
  const keys = entries.map(entry => playerKey(list, entry))
  const indexFor = (key: string) => keys.indexOf(list === 'banned-ips' ? key : key.toLowerCase())
  if (action === 'players.remove') {
    const index = indexFor(text(args, 'key'))
    if (index < 0) throw new Error('Player list entry not found')
    entries.splice(index, 1)
    return
  }

  if (!isEntry(args.entry)) throw new Error('Expected a player list entry')
  const index = action === 'players.edit'
    ? indexFor(args.key === undefined ? playerKey(list, args.entry) : text(args, 'key'))
    : -1
  if (action === 'players.edit' && index < 0) throw new Error('Player list entry not found')

  const entry = { ...entries[index], ...args.entry }
  const duplicate = indexFor(validateEntry(list, entry))
  if (duplicate >= 0 && duplicate !== index) throw new Error('Player list entry already exists')
  if (index < 0) entries.push(entry)
  else entries[index] = entry
}
