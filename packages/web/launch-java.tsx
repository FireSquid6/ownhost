import { useState } from 'react'
import { parseDocument } from 'yaml'
import { javaMajor } from '../common/index.ts'
import { parseObject } from './model.ts'
import { Field, onSubmit } from './ui.tsx'

export function LaunchJava({
  text,
  onChange,
  disabled,
}: {
  text: string
  onChange: (text: string) => void
  disabled: boolean
}) {
  let launch: Record<string, unknown>
  try {
    launch = parseObject(text)
  } catch {
    return <p className="subtle">Fix the YAML mapping to use the Java selector.</p>
  }
  const auto = javaMajor(typeof launch.minecraftVersion === 'string' ? launch.minecraftVersion : undefined)
  const major = typeof launch.java === 'number' ? launch.java : undefined
  const path = typeof launch.javaPath === 'string' ? launch.javaPath : ''
  return (
    <JavaFields
      key={JSON.stringify([major, path])}
      auto={auto}
      major={major}
      path={path}
      disabled={disabled}
      onPick={(selection, value) => {
        const draft = parseDocument(text)
        if (selection === 'external') draft.set('javaPath', value)
        else {
          draft.delete('javaPath')
          draft.set('java', selection === 'auto' ? 'auto' : Number(value))
        }
        onChange(draft.toString())
      }}
    />
  )
}

function JavaFields({
  auto,
  major,
  path,
  disabled,
  onPick,
}: {
  auto: number
  major?: number
  path: string
  disabled: boolean
  onPick: (selection: string, value: string) => void
}) {
  let initial = 'auto'
  if (path) initial = 'external'
  else if (major !== undefined) initial = 'managed'
  const [selection, setSelection] = useState(initial)
  return (
    <form
      className="toolbar launch-java"
      onSubmit={(event) => {
        const data = onSubmit(event)
        onPick(selection, String(data.get('value') ?? '').trim())
      }}
    >
      <Field label="Java selection">
        <select
          value={selection}
          disabled={disabled}
          onChange={(event) => setSelection(event.target.value)}
        >
          <option value="auto">Automatic (Java {auto})</option>
          <option value="managed">Managed Java major</option>
          <option value="external">External executable</option>
        </select>
      </Field>
      {selection === 'managed' && (
        <Field label="Managed Java major">
          <input
            key="managed"
            name="value"
            disabled={disabled}
            type="number"
            min={8}
            max={99}
            required
            defaultValue={major ?? auto}
          />
        </Field>
      )}
      {selection === 'external' && (
        <Field label="External Java path">
          <input
            key="external"
            name="value"
            disabled={disabled}
            required
            defaultValue={path}
            placeholder="Absolute executable path"
          />
        </Field>
      )}
      <button disabled={disabled}>Set Java in draft</button>
    </form>
  )
}
