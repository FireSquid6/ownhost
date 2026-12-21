import { useState } from 'react'
import {
  ChevronRight,
  Download,
  File as FileIcon,
  FilePlus,
  Folder,
  FolderPlus,
  MoreHorizontal,
  RefreshCw,
  Upload,
} from 'lucide-react'
import type { Args, Client } from '../common/index.ts'
import { joinPath, parentPath } from './model.ts'
import {
  Confirm,
  Dialog,
  Editor,
  Empty,
  Failure,
  Field,
  Loading,
  onSubmit,
  Panel,
  downloadUrl,
  useQuery,
  useTask,
  useWorkspace,
} from './ui.tsx'

type Entry = { name: string; directory: boolean; size: number }
type Operation =
  | 'mkdir'
  | 'new file'
  | 'move'
  | 'copy'
  | 'compress'
  | 'extract'
  | 'edit'
  | 'delete'
  | 'upload'
const editableLimit = 2 * 1024 * 1024

export function FilesPanel({
  id,
  template = false,
  path,
  onPath,
}: {
  id: string
  template?: boolean
  path: string
  onPath: (path: string) => void
}) {
  const { client } = useWorkspace()
  const args = { id, ...(template ? { template } : {}) }
  const query = useQuery('files.list', { ...args, path })
  const [selection, setSelection] = useState<{ operation: Operation; entry?: Entry }>()
  const [menu, setMenu] = useState<string>()
  const close = () => setSelection(undefined)
  function select(operation: Operation, entry?: Entry) {
    setMenu(undefined)
    setSelection({ operation, entry })
  }
  const entries = query.data?.toSorted(
    (first, second) =>
      Number(second.directory) - Number(first.directory) || first.name.localeCompare(second.name),
  )
  const target = selection?.entry && joinPath(path, selection.entry.name)
  return (
    <Panel title="Files" icon={<Folder />}>
      <div className="panel-body file-toolbar">
        <nav aria-label="File path" className="file-path">
          <button className="text-button" onClick={() => onPath('')}>
            Root
          </button>
          {path &&
            path.split('/').map((part, index, all) => (
              <span key={index}>
                <ChevronRight />
                <button className="text-button" onClick={() => onPath(all.slice(0, index + 1).join('/'))}>
                  {part}
                </button>
              </span>
            ))}
        </nav>
        <div className="toolbar">
          <button onClick={() => select('mkdir')}>
            <FolderPlus /> Folder
          </button>
          <button onClick={() => select('new file')}>
            <FilePlus /> File
          </button>
          <button onClick={() => select('upload')}>
            <Upload /> Upload
          </button>
          <button className="icon-button" aria-label="Refresh files" onClick={query.reload}>
            <RefreshCw />
          </button>
        </div>
      </div>
      <Failure>{query.error}</Failure>
      {entries ? (
        <ul className="file-list">
          {path && (
            <li>
              <button className="text-button" onClick={() => onPath(parentPath(path))}>
                <Folder /> ..
              </button>
            </li>
          )}
          {entries.map((entry) => (
            <li key={entry.name}>
              <button
                className="text-button filename"
                onClick={() => (entry.directory ? onPath(joinPath(path, entry.name)) : select('edit', entry))}
              >
                {entry.directory ? <Folder /> : <FileIcon />}
                <span>{entry.name}</span>
              </button>
              {!entry.directory && <small>{Intl.NumberFormat().format(entry.size)} B</small>}
              <a
                className="button icon-button"
                aria-label={`Download ${entry.name}`}
                href={downloadUrl({ ...args, path: joinPath(path, entry.name) })}
                download={`${entry.name}${entry.directory ? '.tar.gz' : ''}`}
              >
                <Download />
              </a>
              <div className="entry-actions">
                <button
                  aria-label={`Actions for ${entry.name}`}
                  aria-expanded={menu === entry.name}
                  className="icon-button"
                  onClick={() => setMenu(menu === entry.name ? undefined : entry.name)}
                >
                  <MoreHorizontal />
                </button>
                {menu === entry.name && (
                  <div
                    className="entry-menu"
                    onBlur={(event) => {
                      if (!event.currentTarget.parentElement?.contains(event.relatedTarget))
                        setMenu(undefined)
                    }}
                  >
                    {(
                      [
                        'move',
                        'copy',
                        'compress',
                        ...(!entry.directory && /\.(tar\.gz|tgz)$/i.test(entry.name)
                          ? (['extract'] as const)
                          : []),
                        'delete',
                      ] as const
                    ).map((operation) => (
                      <button key={operation} onClick={() => select(operation, entry)}>
                        {operation === 'move' ? 'Move / rename' : operation}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        !query.error && <Loading />
      )}
      {entries?.length === 0 && <Empty>This folder is empty.</Empty>}
      {selection?.operation === 'delete' && (
        <Confirm
          title={`Delete ${target}?`}
          description="The selected file or folder and its contents will be permanently removed."
          label="Delete"
          onClose={close}
          action={async () => {
            await client.call('files.delete', { ...args, path: target })
            query.reload()
          }}
        />
      )}
      {selection?.operation === 'edit' && (
        <FileEditor
          args={{ ...args, path: target }}
          size={selection.entry!.size}
          filename={selection.entry!.name}
          onClose={close}
          onSaved={query.reload}
        />
      )}
      {selection && selection.operation !== 'delete' && selection.operation !== 'edit' && (
        <FileOperation
          operation={selection.operation}
          path={path}
          target={target}
          args={args}
          onClose={close}
          onDone={query.reload}
        />
      )}
    </Panel>
  )
}

const operationTitle = {
  mkdir: 'Create folder',
  'new file': 'Create text file',
  move: 'Move / rename',
  copy: 'Copy',
  compress: 'Create archive',
  extract: 'Extract archive',
  upload: 'Upload',
}
function FileOperation({
  operation,
  path,
  target,
  args,
  onClose,
  onDone,
}: {
  operation: keyof typeof operationTitle
  path: string
  target?: string
  args: Args
  onClose: () => void
  onDone: () => void
}) {
  const { client } = useWorkspace()
  const task = useTask()
  const [extract, setExtract] = useState(false)
  async function perform(values: FormData) {
    const input = String(values.get('path') ?? '').trim()
    if (operation === 'upload') {
      const file = values.get('file')
      if (!(file instanceof File) || !file.name) throw new Error('Select a file to upload.')
      const dest = input || (!extract ? joinPath(path, file.name) : '')
      if (!dest) throw new Error('Set a destination directory for the archive.')
      if (!window.confirm(`Upload to ${dest}? Existing content may be replaced.`)) return false
      await client.upload({ ...args, path: dest, ...(extract ? { extract: true } : {}) }, file)
    } else if (operation === 'new file') {
      if (!window.confirm(`Write ${input}? Existing content may be replaced.`)) return false
      const content = new Blob([String(values.get('content') ?? '')], { type: 'text/plain' })
      await client.upload({ ...args, path: input }, content)
    } else if (operation === 'mkdir') {
      await client.call('files.mkdir', { ...args, path: input })
    } else {
      await client.call(`files.${operation}`, { ...args, path: target, dest: input })
    }
    onDone()
    onClose()
  }
  return (
    <Dialog title={operationTitle[operation]} onClose={onClose} busy={task.pending}>
      <form
        className="stack"
        onSubmit={(event) => {
          const values = onSubmit(event)
          void task.run(() => perform(values))
        }}
      >
        {target && (
          <p className="subtle">
            Source: <code>{target}</code>
          </p>
        )}
        {operation === 'upload' && (
          <>
            <Field label={extract ? 'Directory archive (.tar.gz)' : 'File'}>
              <input name="file" type="file" accept={extract ? '.tar.gz,.tgz' : undefined} required />
            </Field>
            <label className="check">
              <input
                type="checkbox"
                checked={extract}
                onChange={(event) => setExtract(event.target.checked)}
              />{' '}
              Extract a directory archive on upload
            </label>
          </>
        )}
        <Field label="Destination path from root">
          <input
            name="path"
            defaultValue={
              operation === 'compress'
                ? `${target}.tar.gz`
                : operation === 'upload'
                  ? ''
                  : (target ?? (path ? `${path}/` : ''))
            }
            placeholder={
              operation === 'upload' && !extract
                ? 'Default: original filename in this folder'
                : 'data/example'
            }
            required={operation !== 'upload' || extract}
          />
        </Field>
        {operation === 'new file' && (
          <Field label="Initial content">
            <textarea name="content" rows={5} />
          </Field>
        )}
        <Failure>{task.error}</Failure>
        <div className="toolbar end">
          <button type="button" onClick={onClose} disabled={task.pending}>
            Cancel
          </button>
          <button className="primary" disabled={task.pending}>
            {task.pending ? 'Working…' : operationTitle[operation]}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

async function readText(client: Client, args: Args) {
  const response = await client.download(args)
  const reader = response.body?.getReader()
  if (!reader) throw new Error('The response did not contain a file.')
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  let size = 0
  let text = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > editableLimit) throw new Error('The text editor supports files up to 2 MiB.')
      if (value.includes(0)) throw new Error('Binary files cannot be edited as text.')
      try {
        text += decoder.decode(value, { stream: true })
      } catch {
        throw new Error('Only UTF-8 text can be edited.')
      }
    }
    try {
      return text + decoder.decode()
    } catch {
      throw new Error('Only UTF-8 text can be edited.')
    }
  } finally {
    await reader.cancel()
  }
}

function FileEditor({
  args,
  size,
  filename,
  onClose,
  onSaved,
}: {
  args: Args
  size: number
  filename: string
  onClose: () => void
  onSaved: () => void
}) {
  const { client } = useWorkspace()
  const task = useTask()
  const [initial, setInitial] = useState<string>()
  const [draft, setDraft] = useState('')
  const yaml = /\.ya?ml$/i.test(filename)
  function close() {
    if (initial === undefined || draft === initial || window.confirm('Discard unsaved file changes?'))
      onClose()
  }
  return (
    <Dialog title={`Edit ${filename}`} onClose={close} busy={task.pending}>
      <div className="stack">
        <Failure>{task.error}</Failure>
        {size > editableLimit ? (
          <Empty>Files larger than 2 MiB must be downloaded and edited outside the browser.</Empty>
        ) : initial === undefined ? (
          <button
            onClick={() =>
              void task.run(async () => {
                const text = await readText(client, args)
                setInitial(text)
                setDraft(text)
              })
            }
            disabled={task.pending}
          >
            {task.pending ? 'Reading…' : 'Open as UTF-8 text'}
          </button>
        ) : (
          <>
            <Editor
              label={`Edit ${filename}`}
              initial={initial}
              onChange={setDraft}
              mode={yaml ? 'yaml' : 'text'}
            />
            <button
              className="primary"
              disabled={draft === initial || task.pending}
              onClick={() =>
                void task.run(async () => {
                  if ((await readText(client, args)) !== initial)
                    throw new Error(
                      'The file changed on the runtime. Keep a copy of your draft and reopen the file before saving.',
                    )
                  const content =
                    /\r\n/.test(initial) && !/(?<!\r)\n/.test(initial)
                      ? draft.replace(/\r?\n/g, '\r\n')
                      : draft
                  await client.upload(args, new Blob([content], { type: 'text/plain' }))
                  onSaved()
                  onClose()
                }, `${filename} saved.`)
              }
            >
              Save text
            </button>
          </>
        )}
      </div>
    </Dialog>
  )
}
