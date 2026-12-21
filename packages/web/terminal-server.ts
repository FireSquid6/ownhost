import { Pen } from './terminal-fleet/bun-vt/cell'
import { Parser } from './terminal-fleet/bun-vt/parser'
import { applySgr } from './terminal-fleet/bun-vt/sgr'
import { encodeCell } from './terminal-fleet/encode'
import type { TerminalLine, TerminalRun } from './terminal-view'

const MAX_LINES = 500
const MAX_LINE_LENGTH = 16_384
const MAX_REPLAY_LENGTH = 262_144
// Fleet recognizes the ESC forms of C1 introductions and terminators.
const C1 = /[\u0080-\u009f]/gu
const C1_ESCAPE: Record<string, string> = {
  '\u0090': 'P', '\u0098': 'X', '\u009b': '[', '\u009c': '\\',
  '\u009d': ']', '\u009e': '^', '\u009f': '_',
}
const CONTROL = /[\x00-\x08\x0a-\x1f\x7f-\x9f]/u
const encoder = new TextEncoder()

function renderLine(line: string): TerminalLine {
  if (!CONTROL.test(line)) return line

  const runs: TerminalRun[] = []
  const pen = new Pen()
  let text = ''
  function flush() {
    if (!text) return
    const cell = encodeCell(pen.toCell())
    runs.push(cell === 0 ? { t: text } : { ...cell, t: text })
    text = ''
  }

  const parser = new Parser({
    print: codepoint => { text += String.fromCodePoint(codepoint) },
    execute: control => { if (control === 9) text += '\t' },
    csiDispatch: seq => {
      if (seq.final !== 'm' || seq.prefix || seq.intermediates) return
      flush()
      applySgr(pen, seq.params, seq.colon)
    },
    // Line-based logs may style text but cannot set titles, links or cursor state.
    escDispatch: () => undefined,
    oscDispatch: () => undefined,
  })
  const normalized = line.replace(C1, control => {
    const escape = C1_ESCAPE[control]
    return escape ? `\x1b${escape}` : ''
  })
  parser.write(encoder.encode(normalized))
  flush()
  return runs
}

// The viewer wraps styled text locally instead of choosing the runtime's width.
export function render(lines: string[], _cols: number): TerminalLine[] {
  const replay: TerminalLine[] = []
  let remaining = MAX_REPLAY_LENGTH
  for (let index = lines.length - 1; index >= 0 && replay.length < MAX_LINES; index--) {
    const line = lines[index]!
    const cost = Math.min(line.length, MAX_LINE_LENGTH)
    if (cost > remaining) break
    remaining -= cost
    const clipped = line.length > MAX_LINE_LENGTH
    const source = clipped ? line.slice(0, MAX_LINE_LENGTH - 1).toWellFormed() : line
    const row = renderLine(source)
    if (!clipped) replay.push(row)
    else if (typeof row === 'string') replay.push(`${row}…`)
    else {
      row.push({ t: '…' })
      replay.push(row)
    }
  }
  return replay.reverse()
}
