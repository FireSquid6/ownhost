const blank = /^[ \t\f]*/
const escapeCharacters = new Map([['t', '\t'], ['n', '\n'], ['r', '\r'], ['f', '\f']])
const continuation = /(?:^|[^\\])(?:\\\\)*\\$/
const property = /^((?:\\.|[^\\=: \t\f])*)([ \t\f]*[=:]?[ \t\f]*)([\s\S]*)$/

function decode(value: string) {
  return value.replace(/\\(u[\da-fA-F]{4}|u|[\s\S])|\\$/g, (_, escaped: string | undefined) => {
    if (!escaped) return ''
    if (escaped === 'u') throw new Error('Invalid Unicode escape in server.properties')
    if (escaped.startsWith('u')) return String.fromCharCode(parseInt(escaped.slice(1), 16))
    return escapeCharacters.get(escaped) ?? escaped
  })
}

function encode(value: string, key = false) {
  return value.replace(/[\s\S]/g, (char, index: number) => {
    const separator = key && ' =:!#'.includes(char)
    if (char === '\\' || separator || (char === ' ' && index === 0)) return `\\${char}`
    const code = char.charCodeAt(0)
    return code < 32 || code > 126 ? `\\u${code.toString(16).padStart(4, '0')}` : char
  })
}

function parseProperties(source: string) {
  const entries = new Map<string, { value: string; start: number; end: number; prefix: string }>()
  const lines = [...source.matchAll(/([^\r\n]*)(\r\n|\r|\n|$)/g)].filter(match => match[0])
  for (let index = 0; index < lines.length; index++) {
    const first = lines[index]
    const indent = first[1].match(blank)![0]
    let line = first[1].slice(indent.length)
    if (!line || /^[#!]/.test(line)) continue

    while (continuation.test(line)) {
      line = line.slice(0, -1)
      if (index + 1 === lines.length) break
      line += lines[++index][1].replace(blank, '')
    }
    const [, rawKey, separator, value] = property.exec(line)!
    const key = decode(rawKey)
    const prefix = first === lines[index] ? indent + rawKey + (separator || '=') : `${encode(key, true)}=`
    const end = lines[index].index + lines[index][1].length
    entries.set(key, { value: decode(value), start: first.index, end, prefix })
  }
  return entries
}

const booleans = new Set([
  'allow-flight', 'allow-nether', 'broadcast-console-to-ops', 'broadcast-rcon-to-ops',
  'enable-command-block', 'enable-jmx-monitoring', 'enable-query', 'enable-rcon', 'enable-status',
  'enforce-secure-profile', 'enforce-whitelist', 'force-gamemode', 'generate-structures', 'hardcore',
  'hide-online-players', 'online-mode', 'prevent-proxy-connections', 'pvp', 'require-resource-pack',
  'spawn-animals', 'spawn-monsters', 'spawn-npcs', 'sync-chunk-writes', 'use-native-transport', 'white-list',
])
const ranges = new Map<string, [number, number]>([
  ['max-players', [0, 2147483647]], ['view-distance', [3, 32]], ['simulation-distance', [3, 32]],
  ['max-world-size', [1, 29999984]], ['spawn-protection', [0, 2147483647]], ['op-permission-level', [1, 4]],
  ['function-permission-level', [1, 4]], ['player-idle-timeout', [0, 2147483647]],
  ['query.port', [1, 65535]], ['rcon.port', [1, 65535]], ['network-compression-threshold', [-1, 2147483647]],
])
const choices = new Map([
  ['difficulty', ['peaceful', 'easy', 'normal', 'hard']],
  ['gamemode', ['survival', 'creative', 'adventure', 'spectator']],
])

function validate(key: string, value: string) {
  if (!key.trim() || /\p{Cc}/u.test(key)) throw new Error('Invalid property key')
  if (key === 'server-port' || key === 'server-ip') throw new Error('Bind address and port are managed by Ownhost')
  if (booleans.has(key) && !['true', 'false'].includes(value)) throw new Error(`${key} must be true or false`)
  const range = ranges.get(key)
  if (range && (!/^-?\d+$/.test(value) || Number(value) < range[0] || Number(value) > range[1])) {
    throw new Error(`${key} must be an integer from ${range[0]} to ${range[1]}`)
  }
  const allowed = choices.get(key)
  if (allowed && !allowed.includes(value)) throw new Error(`${key} must be one of: ${allowed.join(', ')}`)
}

function loadProperties(bytes: Buffer) {
  try {
    const source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    return { source, encoding: 'utf8' as const }
  } catch {
    return { source: bytes.toString('latin1'), encoding: 'latin1' as const }
  }
}

export function getProperties(bytes: Buffer): Record<string, string> {
  const { source } = loadProperties(bytes)
  return Object.fromEntries([...parseProperties(source)].map(([key, entry]) => [key, entry.value]))
}

export function setProperty(bytes: Buffer, key: string, value: string): Buffer {
  validate(key, value)
  const { source, encoding } = loadProperties(bytes)
  const entry = parseProperties(source).get(key)
  if (entry?.value === value) return bytes
  if (entry) {
    const updated = entry.prefix + encode(value)
    return Buffer.from(source.slice(0, entry.start) + updated + source.slice(entry.end), encoding)
  }

  const newline = source.match(/\r\n|\r|\n/)?.[0] ?? '\n'
  const separator = source && !/[\r\n]$/.test(source) ? newline : ''
  return Buffer.from(`${source}${separator}${encode(key, true)}=${encode(value)}${newline}`, encoding)
}
