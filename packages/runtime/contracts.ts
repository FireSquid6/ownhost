import type { Config, Instance, Args, Action, EventRecord } from '../common'
export interface Hooks {
  root: string
  config(): Config
  servers(): Instance[]
  event(level: EventRecord['level'], message: string, server?: string): void
  change(): void
  log(id: string, line: string): void
}
export interface Progress {
  signal: AbortSignal
  update(percent: number, message: string): void
}
export interface Processes {
  runningConfig?(id: string): Instance['config'] | undefined
  pid?(id: string): number | undefined
  state(id: string): Omit<Instance, 'id' | 'config'>
  start(id: string, progress?: Progress): Promise<void>
  stop(id: string): Promise<void>
  shutdown(): Promise<void>
  send(id: string, command: string): void
  logs(id: string): string[]
  subscribe(id: string, cb: (line: string) => void): () => void
}
export interface BackupHooks extends Hooks {
  processes: Processes
  enqueue(id: string): void
  lastSchedule(id: string): number | undefined
  setLastSchedule(id: string, at: number): void
  clone(
    source: string,
    newId: string,
    template?: string,
    prepare?: (stagedDir: string) => Promise<void>,
  ): Promise<void>
}
export interface FileHooks extends Hooks {
  runningConfig?: Processes['runningConfig']
  apply(id: string, template: boolean, config: unknown): Promise<void>
}
export interface NetworkHooks extends Hooks {
  status(connected: boolean, version?: string, warning?: string): void
}
export interface Principal {
  id: string
  email: string
  sessionId: string
}
export interface Auth {
  first(email: string, password: string): Promise<void>
  login(email: string, password: string, browser: boolean, code?: string): Promise<{ token: string }>
  verify(token: string): Principal | undefined
  call(user: Principal | null, action: Action, args: Args): Promise<unknown>
}
