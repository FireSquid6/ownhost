import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AlertCircle, Check, Copy, LoaderCircle, X } from 'lucide-react'
import { EditorView, basicSetup } from 'codemirror'
import { yaml } from '@codemirror/lang-yaml'
import { Compartment } from '@codemirror/state'
import { oneDark } from '@codemirror/theme-one-dark'
import { message } from '../common/index.ts'
import type { Action, Args, Client, Result, Snapshot } from '../common/index.ts'
import { isUnauthorized } from './model.ts'

export const Workspace = createContext<{
  client: Client
  snapshot: Snapshot
  refresh: () => void
  expire: () => void
  notify: (text: string, error?: boolean) => void
} | null>(null)
export const useWorkspace = () => useContext(Workspace)!

export function useQuery<A extends Action>(action: A, args: Args = {}) {
  const { client, expire } = useWorkspace()
  const key = JSON.stringify(args)
  const [revision, setRevision] = useState(0)
  const requestKey = `${action}:${key}`
  const [state, setState] = useState<{ key: string; data?: Result<A, Args>; error?: string }>()
  useEffect(() => {
    let current = true
    client.call(action, JSON.parse(key) as Args).then(
      (data) => {
        if (current) setState({ key: requestKey, data })
      },
      (error) => {
        if (!current) return
        if (isUnauthorized(error)) expire()
        setState((previous) => ({
          key: requestKey,
          data: previous?.key === requestKey ? previous.data : undefined,
          error: message(error),
        }))
      },
    )
    return () => {
      current = false
    }
  }, [action, client, expire, key, requestKey, revision])
  const reload = useCallback(() => setRevision((value) => value + 1), [])
  return { ...(state?.key === requestKey ? state : undefined), reload }
}

export function useTask() {
  const { expire, notify, refresh } = useWorkspace()
  const active = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function run(task: () => Promise<unknown>, success?: string) {
    if (active.current) return
    active.current = true
    setPending(true)
    setError('')
    try {
      const result = await task()
      if (result === false) return
      if (success) notify(success)
      refresh()
    } catch (error) {
      if (isUnauthorized(error)) expire()
      else setError(message(error))
    } finally {
      active.current = false
      setPending(false)
    }
  }
  return { pending, error, run }
}

export function Panel({
  title,
  icon,
  action,
  children,
  className = '',
}: {
  title: string
  icon?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`panel ${className}`}>
      <div className="panel-head">
        <h2>
          {icon}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function PageTitle({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: ReactNode
}) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {description && <p className="subtle">{description}</p>}
      </div>
      {children}
    </div>
  )
}

export const Badge = ({ state, children }: { state: string; children?: ReactNode }) => (
  <span className={`badge ${state}`}>
    <i />
    {children ?? state}
  </span>
)

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>
export const Failure = ({ children }: { children?: ReactNode }) =>
  children ? (
    <p role="alert" className="failure">
      <AlertCircle />
      {children}
    </p>
  ) : null
export const Loading = () => (
  <p role="status" className="empty">
    <LoaderCircle className="spinner" /> Loading…
  </p>
)

export function Dialog({
  title,
  children,
  onClose,
  busy = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <div className="dialog-head">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close dialog"
          onClick={onClose}
          disabled={busy}
        >
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function Confirm({
  title,
  description,
  label,
  onClose,
  action,
}: {
  title: string
  description: string
  label: string
  onClose: () => void
  action: () => Promise<unknown>
}) {
  const task = useTask()
  return (
    <Dialog title={title} onClose={onClose} busy={task.pending}>
      <p>{description}</p>
      <Failure>{task.error}</Failure>
      <div className="toolbar end">
        <button autoFocus onClick={onClose} disabled={task.pending}>
          Cancel
        </button>
        <button
          className="danger"
          disabled={task.pending}
          onClick={() =>
            void task.run(async () => {
              await action()
              onClose()
            })
          }
        >
          {task.pending ? 'Working…' : label}
        </button>
      </div>
    </Dialog>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function Editor({
  label,
  initial,
  onChange,
  mode = 'text',
}: {
  label: string
  initial: string
  onChange: (text: string) => void
  mode?: 'text' | 'yaml'
}) {
  const container = useRef<HTMLDivElement>(null)
  const change = useRef(onChange)
  const original = useRef(initial)
  change.current = onChange
  useEffect(() => {
    const theme = new Compartment()
    const editorTheme = () => document.documentElement.style.colorScheme === 'dark' ? oneDark : []
    const view = new EditorView({
      parent: container.current!,
      doc: original.current,
      extensions: [
        basicSetup,
        theme.of(editorTheme()),
        ...(mode === 'yaml' ? [yaml()] : []),
        EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false' }),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) change.current(update.state.doc.toString())
        }),
      ],
    })
    const updateTheme = () => view.dispatch({ effects: theme.reconfigure(editorTheme()) })
    window.addEventListener('ownhost-theme', updateTheme)
    return () => {
      window.removeEventListener('ownhost-theme', updateTheme)
      view.destroy()
    }
  }, [label, mode])
  return <div ref={container} className="editor" />
}

export function onSubmit(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  return new FormData(event.currentTarget)
}
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export function downloadUrl(args: Args) {
  return `/api/transfer?args=${encodeURIComponent(JSON.stringify(args))}`
}

export function CopyValue({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(value)
      setError('')
      setCopied(true)
    } catch {
      setError('Clipboard unavailable. Select and copy the value manually.')
    }
  }
  return (
    <>
      <div className="copy-value">
        <input readOnly value={value} aria-label={label} onFocus={(event) => event.currentTarget.select()} />
        <button onClick={() => void copy()}>
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <Failure>{error}</Failure>
    </>
  )
}
