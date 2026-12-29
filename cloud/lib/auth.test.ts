import assert from 'node:assert/strict'
import { test } from 'node:test'
import { requestIP } from './auth'

const ip = (value?: string) => requestIP(new Headers(value ? { 'fly-client-ip': value } : {}))

test('rate limits key on the Fly client address, grouping IPv6 by /64', () => {
  assert.equal(ip(), 'local')
  assert.equal(ip('203.0.113.7'), '203.0.113.7')
  assert.equal(ip('::ffff:203.0.113.7'), '::ffff:203.0.113.7')
  assert.equal(ip('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2::/64')
  assert.equal(ip('2001:db8:1:2::9'), '2001:db8:1:2::/64')
  assert.equal(ip('2001:db8::1'), '2001:db8:0:0::/64')
  assert.notEqual(ip('2001:db8:1:2::9'), ip('2001:db8:1:3::9'))
})
