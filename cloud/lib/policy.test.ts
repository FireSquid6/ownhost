import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entitlementEnd, nextFreeSlot, paid, validHandle, week, worldLabel } from './policy'

const start = new Date('2030-01-01T12:00:00Z')

test('a Free account can republish the same server but cannot switch before seven days', () => {
  const selected = nextFreeSlot({ freeServer: null, freeChangedAt: null }, 'first', start)
  assert(selected?.changed)
  assert.deepEqual(nextFreeSlot(selected, 'first', start), { changed: false })
  assert.equal(nextFreeSlot(selected, 'second', new Date(+start + week - 1)), null)
  assert.equal(nextFreeSlot(selected, 'second', new Date(+start + week))?.changed, true)
})

test('failed renewals get seven days; scheduled cancellation does not', () => {
  const canceled = entitlementEnd(start, false)
  const renewal = entitlementEnd(start, true)
  assert.equal(paid(canceled, start), false)
  assert.equal(paid(renewal, start), true)
  assert.equal(paid(renewal, new Date(+start + week)), false)
  assert.equal(paid(null, new Date(+start - 1)), false)
})

test('handles cannot shadow Ownhost infrastructure and world labels follow DNS limits', () => {
  assert(validHandle('jonathan-2'))
  for (const input of ['free', 'relay', '*.ownhost.dev', '-jonathan', 'jo_nathan', 'a'.repeat(33)]) {
    assert.equal(validHandle(input), false, input)
  }
  assert(worldLabel.test('a'.repeat(63)))
  assert(!worldLabel.test('a'.repeat(64)))
})
