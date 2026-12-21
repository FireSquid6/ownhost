import {
  constants, closeSync, fstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import type { ServerConfig } from '../common'

function logicalProperties(contents: string) {
  const lines = contents.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? []
  const properties: { raw: string; logical: string }[] = []
  let continued = false
  for (const raw of lines) {
    const line = raw.replace(/(?:\r\n|\r|\n)$/, '').replace(/^[\t\f ]+/, '')
    if (!continued) properties.push({ raw: '', logical: '' })
    const prop = properties[properties.length - 1]!
    prop.raw += raw
    const comment: boolean = !continued && /^[#!]/.test(line)
    const endsWithUnpairedEscape = /(?:^|[^\\])(?:\\\\)*\\$/.test(line)
    continued = !comment && endsWithUnpairedEscape
    prop.logical += continued ? line.slice(0, -1) : line
  }
  return { properties, continued }
}

function propertyKey(line: string) {
  if (/^[#!]/.test(line)) return ''
  const encoded = /^(?:\\.|[^\\\t\f :=])*/.exec(line)?.[0] ?? ''
  return encoded.replace(/\\(?:u([0-9a-fA-F]{4})|(.))/g, (_, hex, char) => (
    hex ? String.fromCharCode(parseInt(hex, 16)) : char
  ))
}

export function enforceProperties(cwd: string, { bind, port }: ServerConfig['minecraft']) {
  const path = join(cwd, 'server.properties')
  let contents = ''
  let mode = 0o600
  try {
    const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = fstatSync(descriptor)
      if (!stat.isFile()) throw new Error('server.properties must be a regular file')
      mode = stat.mode & 0o777
      contents = readFileSync(descriptor, 'latin1')
    } finally {
      closeSync(descriptor)
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  const { properties, continued } = logicalProperties(contents)
  const managed = new Set(['server-ip', 'server-port'])
  const unmanaged = properties.filter(prop => !managed.has(propertyKey(prop.logical)))
  let updated = unmanaged.map(prop => prop.raw).join('')
  const newline = contents.match(/\r\n|\r|\n/)?.[0] ?? '\n'
  if (updated && !/[\r\n]$/.test(updated)) updated += newline
  if (continued && updated.endsWith(properties.at(-1)!.raw)) updated += newline
  updated += `server-ip=${bind}${newline}server-port=${port}${newline}`
  if (updated === contents) return

  const temporary = join(cwd, `.ownhost-properties-${crypto.randomUUID()}`)
  const descriptor = openSync(temporary, 'wx', mode)
  try {
    try {
      writeFileSync(descriptor, updated, 'latin1')
    } finally {
      closeSync(descriptor)
    }
    renameSync(temporary, path)
  } catch (error) {
    unlinkSync(temporary)
    throw error
  }
}
