import { expect, test } from 'bun:test'
import { render } from './terminal-server'

const ESC = '\x1b'

test('encodes Fleet SGR styles as compact, Unicode-safe webterm runs', () => {
  expect(render([`raw 字👩‍💻 é ${ESC}[1;31mred${ESC}[0m ${ESC}[38:2::60:70:80mRGB`, 'next'], 12))
    .toEqual([[
      { t: 'raw 字👩‍💻 é ' }, { t: 'red', f: 1, a: 1 }, { t: ' ' }, { t: 'RGB', f: [60, 70, 80] },
    ], 'next'])
})

test('discards escape actions other than styling without consuming subsequent lines', () => {
  const logs = [
    `prefix${ESC}]8;;https://example.invalid${ESC}\\<script>${ESC}[999999I text`,
    `${ESC}]unfinished`,
    '\u009b32mgreen\u009b0m',
    'still here',
  ]
  expect(render(logs, 200)).toEqual([
    [{ t: 'prefix<script> text' }], [], [{ t: 'green', f: 2 }], 'still here',
  ])
})

test('bounds replay by count and raw text length, favoring the newest logs', () => {
  const many = Array.from({ length: 1_000 }, (_, index) => `line ${index}`)
  const result = render(many, 120)
  expect(result).toHaveLength(500)
  expect(result.at(0)).toBe('line 500')
  expect(result.at(-1)).toBe('line 999')

  const large = render(Array(500).fill('x'.repeat(30_000)), 120)
  expect(large).toHaveLength(16)
  expect(large.at(-1)).toBe('x'.repeat(16_383) + '…')
})
