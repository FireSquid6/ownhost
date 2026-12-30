import type { CSSProperties } from 'react'
import { DEFAULT_PALETTE } from './terminal-fleet/bun-vt/color'
import { ATTR, type WireCellObject, type WireColor } from './terminal-fleet/protocol'

export type TerminalRun = Pick<WireCellObject, 'a' | 'f' | 'b' | 'u'> & { t: string }
export type TerminalLine = string | TerminalRun[]

const ANSI = [
  'light-dark(#282828, #928374)', 'var(--red)', 'var(--green)', 'var(--amber)',
  'light-dark(#24536b, #83a598)', 'light-dark(#8f3f71, #d3869b)',
  'light-dark(#336657, #8ec07c)', 'var(--ink)',
  'var(--muted)', 'light-dark(#af2000, #ffa090)', 'light-dark(#405500, #c9d84f)',
  'light-dark(#773800, #ffda75)', 'light-dark(#16465c, #aed6eb)',
  'light-dark(#77285d, #f5b0cf)', 'light-dark(#234d40, #b8dfa9)', 'var(--heading)',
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
