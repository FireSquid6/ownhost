import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { Launch, ServerConfig } from '../common'
import type { Progress } from './contracts'

export type LaunchCommand = {
  cwd: string
  argv: [string, ...string[]]
  env: Record<string, string>
}

export function substitute(value: string, data: string, config: ServerConfig, java?: string) {
  const tokens = {
    java, serverDir: data, memory: String(config.memoryMB), port: String(config.minecraft.port),
  }
  return value.replace(/\{(java|serverDir|memory|port)\}/g, (_, key: keyof typeof tokens) => {
    const replacement = tokens[key]
    if (replacement === undefined) throw new Error(`{${key}} is not available in this launch setting`)
    return replacement
  })
}

function within(base: string, target: string, setting: string) {
  const check = (path: string) => {
    const suffix = relative(base, path)
    if (isAbsolute(suffix) || suffix === '..' || suffix.startsWith(`..${sep}`)) {
      throw new Error(`${setting} must stay inside ${base}`)
    }
  }
  const path = resolve(base, target)
  check(path)
  const canonical = realpathSync(path)
  check(canonical)
  return canonical
}

export function launchDirectory(data: string, config: ServerConfig, java?: string) {
  const base = realpathSync(data)
  const target = substitute(config.launch.cwd, base, config, java)
  const cwd = within(base, target, 'Launch working directory')
  if (!statSync(cwd).isDirectory()) throw new Error('Launch working directory must be a directory')
  return cwd
}

const usesJava = (value: string) => value.includes('{java}')

export function needsJava(settings: Launch) {
  return settings.mode !== 'custom' ||
    [settings.cwd, settings.executable ?? '', ...settings.args, ...Object.values(settings.env)].some(usesJava)
}

export async function launchCommand(
  root: string, data: string, config: ServerConfig, progress: Progress,
): Promise<LaunchCommand> {
  const settings = config.launch
  const { mode } = settings
  const custom = mode === 'custom'
  const target = { custom: settings.executable, jar: settings.jar, args: settings.argsFile }[mode]
  if (!target) {
    throw new Error(custom ? 'Custom launch requires an executable' : 'Args launch requires an args file')
  }
  const location = (java?: string) => {
    const cwd = launchDirectory(data, config, java)
    if (custom) return { cwd, entry: [] }
    const path = resolve(cwd, substitute(target, data, config, java))
    const file = within(data, path, 'Java launch file')
    if (!statSync(file).isFile()) throw new Error(`Launch file must be a regular file: ${file}`)
    return { cwd, entry: mode === 'jar' ? ['-jar', file] : [`@${file}`] }
  }

  const preflight = !usesJava(settings.cwd) && (custom || !usesJava(target)) ? location() : undefined
  let java: string | undefined
  if (needsJava(settings)) {
    const javaPath = settings.javaPath && substitute(settings.javaPath, data, config)
    const { resolveJava } = await import('./java')
    java = await resolveJava(root, { ...settings, javaPath }, progress)
  }
  progress.signal.throwIfAborted()
  const expand = (value: string) => substitute(value, data, config, java)
  const { cwd, entry } = preflight ?? location(java)
  const env = {
    ...Object.fromEntries(Object.entries(settings.env).map(([key, value]) => [key, expand(value)])),
    OWNHOST_DATA_DIR: data,
    OWNHOST_PORT: String(config.minecraft.port),
    OWNHOST_MEMORY_MB: String(config.memoryMB),
  }
  const args = settings.args.map(expand)
  if (custom) {
    const name = expand(target)
    const isPath = isAbsolute(name) || name.includes('/') || name.includes(sep)
    const executable = isPath ? resolve(data, name) : name
    return { cwd, argv: [executable, ...args], env }
  }
  if (args.length === 0) args.push('nogui')
  return {
    cwd, env, argv: [java!, `-Xmx${config.memoryMB}M`, ...settings.jvmArgs.map(expand), ...entry, ...args],
  }
}
