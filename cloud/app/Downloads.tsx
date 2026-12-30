'use client'

import { useEffect, useState } from 'react'
import type { latestRelease } from '../lib/releases'

const builds = {
  Linux: [
    { name: 'ownhost-linux-x64', label: 'Linux · Intel / AMD (x64)' },
    { name: 'ownhost-linux-arm64', label: 'Linux · ARM64' },
  ],
  macOS: [{ name: 'ownhost-darwin-arm64', label: 'macOS · Apple Silicon' }],
  Windows: [],
}
type Platform = keyof typeof builds
const platforms: Platform[] = ['Linux', 'macOS', 'Windows']
const command = 'curl -fsSL https://ownhost.dev/docs/install.sh | sh'

function currentPlatform(): Platform | null {
  const agent = navigator.userAgent
  if (/Android|iPhone|iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1))
    return null
  if (/Windows/.test(agent)) return 'Windows'
  if (/Macintosh/.test(agent)) return 'macOS'
  if (/Linux/.test(agent)) return 'Linux'
  return null
}

export function Downloads({ release, url }: { release: ReturnType<typeof latestRelease>; url: string }) {
  const [platform, setPlatform] = useState<Platform | null>(null)
  const [copyStatus, setCopyStatus] = useState('Copy')
  useEffect(() => setPlatform(currentPlatform()), [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(command)
      setCopyStatus('Copied!')
    } catch {
      setCopyStatus('Select the command to copy it manually.')
    }
  }

  return (
    <>
      <div className="platforms" role="group" aria-label="Host operating system">
        {platforms.map((name) => (
          <button
            key={name}
            disabled={!builds[name].length}
            aria-pressed={platform === name}
            onClick={() => setPlatform(name)}
          >
            {name}
            {name === 'Windows' && <small>Coming soon</small>}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {!platform && <p>Choose the operating system on the computer that will host your world.</p>}
        {platform === 'Windows' && (
          <p>
            Windows support is coming soon. For now, you can host on Linux or an Apple Silicon Mac and play
            from Windows.
          </p>
        )}
        {platform && platform !== 'Windows' && (
          <>
            <p>
              Open Terminal on your {platform === 'Linux' ? 'Linux computer' : 'Apple Silicon Mac'} and paste
              this command. The installer picks the right download for you.
            </p>
            <div className="install-command">
              <code>{command}</code>
              <button onClick={copy}>{copyStatus}</button>
            </div>
            <p>
              Next, <a href="/docs/install/">set up your login and start Ownhost</a>. You’ll manage your
              servers in a browser.
            </p>
            {platform === 'macOS' ? (
              <small>Intel Macs aren’t supported.</small>
            ) : (
              <small>Requires Linux with glibc, such as Ubuntu or Debian.</small>
            )}
            {release && (
              <div className="downloads">
                {builds[platform].map(({ name, label }) =>
                  release.assets.includes(name) ? (
                    <a key={name} href={`${url}/download/${release.tag}/${name}`}>
                      ↓ Download for {label}
                    </a>
                  ) : (
                    <span key={name}>
                      {label} unavailable for {release.tag}
                    </span>
                  ),
                )}
              </div>
            )}
          </>
        )}
      </div>
      <p className="version">
        {release ? (
          <a href={`${url}/tag/${release.tag}`}>
            Ownhost {release.tag}
            {release.prerelease && ' · Prerelease'}
          </a>
        ) : (
          'Version unavailable.'
        )}
        {' · '}
        <a href={url}>All releases</a>
      </p>
    </>
  )
}
