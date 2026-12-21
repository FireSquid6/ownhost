import type { CSSProperties } from 'react'
import { DEFAULT_PALETTE } from './terminal-fleet/bun-vt/color'
import { ATTR, type WireCellObject, type WireColor } from './terminal-fleet/protocol'

export type TerminalRun = Pick<WireCellObject, 'a' | 'f' | 'b' | 'u'> & { t: string }
export type TerminalLine = string | TerminalRun[]

const ANSI = [
  '#333b48', '#f87171', '#86efac', '#fbbf24', '#93c5fd', '#e9a2ff', '#67e8f9', '#e2e8f0',
  '#9aa9be', '#fca5a5', '#bbf7d0', '#fde68a', '#bfdbfe', '#f5d0fe', '#a5f3fc', '#ffffff',
]
const UNDERLINES = ['solid', 'solid', 'double', 'wavy', 'dotted', 'dashed'] as const

function color(value: WireColor | undefined, fallback: string) {
  if (value === undefined) return fallback
  if (typeof value !== 'number') return `rgb(${value.join(',')})`
  const rgb = DEFAULT_PALETTE[value]
  return ANSI[value] ?? (rgb ? `rgb(${rgb.join(',')})` : fallback)
}

export function runStyle(run: TerminalRun): CSSProperties {
  const flags = run.a ?? 0
  const inverse = flags & ATTR.inverse
  const fg = color(run.f, 'var(--console-fg)')
  const bg = color(run.b, 'var(--console-bg)')
  const paintedBackground = run.b === undefined ? undefined : bg
  const decoration = [
    run.u && 'underline',
    flags & ATTR.strikethrough && 'line-through',
    flags & ATTR.overline && 'overline',
  ].filter(Boolean).join(' ')
  return {
    color: inverse ? bg : fg,
    backgroundColor: inverse ? fg : paintedBackground,
    fontWeight: flags & ATTR.bold ? 700 : undefined,
    fontStyle: flags & ATTR.italic ? 'italic' : undefined,
    opacity: flags & ATTR.faint ? 0.7 : undefined,
    textDecorationLine: decoration || undefined,
    textDecorationStyle: run.u ? UNDERLINES[run.u] : undefined,
  }
}
