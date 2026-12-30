import assert from 'node:assert/strict'
import { test } from 'node:test'
import { latestRelease } from './releases'

const published = { draft: false, prerelease: false, tag_name: 'v0.9.0', assets: [] }

test('downloads follow the highest published version including prereleases, not release order', () => {
  const release = latestRelease([
    { ...published, draft: true, tag_name: 'v1.0.0' },
    published,
    { ...published, tag_name: 'v0.10.0', prerelease: true, assets: [{ name: 'ownhost-linux-x64' }] },
  ])
  assert.deepEqual(release, { tag: 'v0.10.0', prerelease: true, assets: ['ownhost-linux-x64'] })
})

test('no usable release means no direct downloads', () => {
  assert.equal(latestRelease([{ ...published, tag_name: 'main' }]), null)
})
