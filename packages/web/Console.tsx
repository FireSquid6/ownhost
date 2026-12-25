import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { message, type Client } from '../common'
import { watchReplay } from './terminal-replay'
import { runStyle, type TerminalLine } from './terminal-view'
import './terminal-console.css'

type Props = { id: string; client: Client }
type Command = { text: string; pending?: boolean; notice?: string; error?: string }
const emptyCommand: Command = { text: '' }

function ConsoleOutput({ id, client }: Props) {
  const [lines, setLines] = useState<TerminalLine[]>()
  const [error, setError] = useState('')
  const log = useRef<HTMLDivElement>(null)
  const [following, setFollowing] = useState(true)

  useEffect(() => watchReplay(client, id, update => {
    if ('error' in update) setError(update.error)
    else {
      setLines(update.lines)
      setError('')
    }
  }), [client, id])
  useLayoutEffect(() => {
    if (following && log.current) log.current.scrollTop = log.current.scrollHeight
  }, [following, lines])

  let empty = 'Loading console…'
  if (lines) empty = 'No console output yet.'
  else if (error) empty = 'Console output unavailable.'

  return <>
    <div className="toolbar oh-console-controls">
      <span className="oh-console-muted">{following ? 'Following latest output' : 'Not following latest output'}</span>
      <button type="button" onClick={() => setFollowing(true)}>Jump to latest</button>
    </div>
    <div className="oh-console-output" aria-label={`Recent logs for ${id}`} tabIndex={0}
      role="region" ref={log} onScroll={({ currentTarget }) => {
        const { scrollTop, scrollHeight, clientHeight } = currentTarget
        setFollowing(scrollHeight - clientHeight - scrollTop <= 8)
      }}>
      {!lines?.length && <span className="oh-console-muted">{empty}</span>}
      {lines?.map((line, index) => <div key={index} className="oh-console-line" dir="auto">
        {typeof line === 'string' ? line : line.map((run, runIndex) =>
          <span key={runIndex} style={runStyle(run)}>{run.t}</span>)}
      </div>)}
    </div>
    {error && <p role="alert" className="oh-console-error">Console output: {error}</p>}
  </>
}

export default function Console({ id, client }: Props) {
  const input = useId()
  const [drafts, setDrafts] = useState<Map<string, Command>>(() => new Map())
  const command = drafts.get(id) ?? emptyCommand

  function updateDraft(patch: Partial<Command>) {
    setDrafts(previous => {
      const next = new Map(previous)
      next.set(id, { ...(previous.get(id) ?? emptyCommand), ...patch })
      return next
    })
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (command.pending || !command.text.trim()) return
    if (/[\r\n\0]/u.test(command.text)) {
      updateDraft({ error: 'Enter a single Minecraft command.', notice: undefined })
      return
    }
    updateDraft({ pending: true, error: undefined, notice: undefined })
    try {
      await client.call('console.send', { id, command: command.text })
      updateDraft({ text: '', pending: false, notice: 'Delivered to server stdin.' })
    } catch (error) {
      updateDraft({ pending: false, error: message(error) })
    }
  }

  return <section className="oh-console" aria-label={`${id} console`}>
    <div className="oh-console-heading"><strong>{id}</strong><span>Server console</span></div>
    <ConsoleOutput key={id} id={id} client={client} />
    <form className="oh-console-command" onSubmit={send}>
      <label htmlFor={input}>Minecraft command</label>
      <input id={input} type="text" autoComplete="off" spellCheck={false} placeholder="e.g. list"
        value={command.text} readOnly={command.pending}
        onChange={event => updateDraft({ text: event.target.value, notice: undefined, error: undefined })} />
      <button type="submit" disabled={command.pending || !command.text.trim()}>
        {command.pending ? 'Sending…' : 'Send'}
      </button>
    </form>
    {command.notice && <p role="status" className="oh-console-muted">{command.notice}</p>}
    {command.error && <p role="alert" className="oh-console-error">{command.error}</p>}
  </section>
}
