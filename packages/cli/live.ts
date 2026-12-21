import { createInterface } from 'node:readline'
import { stripVTControlCharacters } from 'node:util'
import type { Client, Snapshot, Job } from '../common/index'
import { CliError, interruption, observe, output, streamDenied, waitForJob } from './io'

export async function snapshots(
  client: Client,
  publish: (snapshot: Snapshot) => void,
  follow: boolean,
) {
  if (!follow) return publish(await client.overview())
  const interrupt = interruption()
  try {
    await observe(client, () => client.overview(), publish, interrupt.signal)
  } finally {
    interrupt.close()
  }
}

function jobProgress(job: Job) {
  const width = 20
  const percent = Math.round(Math.min(100, Math.max(0, job.progress || 0)))
  const filled = Math.floor((percent * width) / 100)
  const bar = '#'.repeat(filled) + '-'.repeat(width - filled)
  const text = stripVTControlCharacters(job.message).replace(/[\r\n]/g, ' ')
  process.stderr.write(`${job.id}: [${bar}] ${percent}% ${job.state} ${text}\n`)
}

export async function reportJob(
  client: Client,
  jobOrId: Job | string,
  json: boolean,
  detach = false,
  follow = false,
) {
  const initial = typeof jobOrId === 'string' ? undefined : jobOrId
  if (detach) return output(initial, json)
  const id = typeof jobOrId === 'string' ? jobOrId : jobOrId.id
  const job = await waitForJob(
    client,
    id,
    (update) => {
      if (follow) output(update, json)
      else if (!json) jobProgress(update)
    },
    initial,
  )
  if (!json && !follow) jobProgress(job)
  output(job, json)
  if (job.state !== 'succeeded') throw new CliError(job.message || `Job ${job.state}.`, 4)
}

export async function logs(
  client: Client,
  id: string,
  json: boolean,
  follow: boolean,
  interactive = false,
) {
  function publish(line: string) {
    if (json) output({ server: id, line: stripVTControlCharacters(line) }, true)
    else process.stdout.write(line + '\n')
  }

  if (!follow) {
    const lines: string[] = await client.call('console.logs', { id })
    for (const line of lines) publish(line)
    return
  }

  const interrupt = interruption()
  const controller = new AbortController()
  const onInterrupt = () => controller.abort(interrupt.signal.reason)
  interrupt.signal.addEventListener('abort', onInterrupt, { once: true })
  const signal = controller.signal
  const done = new Promise<void>((resolve, reject) => {
    signal.addEventListener(
      'abort',
      () => (signal.reason === EOF ? resolve() : reject(signal.reason)),
      { once: true },
    )
  })
  let close: (() => void) | undefined
  let input: ReturnType<typeof createInterface> | undefined
  let pending: string[] | undefined = []
  let connected = false
  const ready = Promise.withResolvers<Error | undefined>()
  const replay = (): Promise<string[]> => client.call('console.logs', { id })
  try {
    close = client.stream(
      (event) => {
        if (event.type === 'change') {
          connected = true
          ready.resolve(undefined)
        }
        if (signal.aborted || event.type !== 'log' || event.server !== id || event.line === undefined)
          return
        // Bound buffering before replay and when a downstream reader cannot keep up.
        if ((pending && pending.length >= 4096) || process.stdout.writableLength > 4 * 1024 * 1024) {
          return controller.abort(
            new CliError('Log output is not keeping up; reconnect to replay recent lines.', 1),
          )
        }
        if (pending) pending.push(event.line)
        else publish(event.line)
      },
      (error) => {
        if (streamDenied(error)) controller.abort(error)
        else if (!connected) ready.resolve(error)
      },
    )
    const needsReplay = !connected
    let history = await Promise.race([replay(), done])
    if (needsReplay && !signal.aborted) {
      const error = await Promise.race([ready.promise, done])
      if (error) throw error
      history = await Promise.race([replay(), done])
    }
    if (!history || signal.aborted) return
    for (const line of history) publish(line)
    for (const line of pending) publish(line)
    pending = undefined
    if (interactive) {
      input = createInterface({ input: process.stdin, terminal: false })
      void sendLines(client, id, input, signal).then(
        () => controller.abort(EOF),
        (error) => controller.abort(error),
      )
    }
    await done
  } finally {
    close?.()
    input?.close()
    interrupt.close()
  }
}

const EOF = Symbol('console input closed')
async function sendLines(
  client: Client,
  id: string,
  input: ReturnType<typeof createInterface>,
  signal: AbortSignal,
) {
  for await (const command of input) {
    if (signal.aborted) return
    await client.call('console.send', { id, command })
  }
}
