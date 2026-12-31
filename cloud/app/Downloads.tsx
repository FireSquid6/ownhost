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
const platformIcons: Record<Platform, string> = {
  Linux: `M12 1C8.7 1 7 3.8 7 7c0 3-4 5.8-4 9.5 0 1 .3 1.7.8 2.2L2 20.5
    C.8 22 3 23 7 23c2 0 3-.4 3.5-1h3c.5.6 1.5 1 3.5 1 4 0 6.2-1 5-2.5l-1.8-1.8
    c.5-.5.8-1.2.8-2.2C21 12.8 17 10 17 7c0-3.2-1.7-6-5-6Z
    M10 5a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm4 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z
    M9 8l3 1 3-1-3 3-3-3Zm3 4c2.8 0 5 2 5 5s-2.2 4-5 4-5-1-5-4 2.2-5 5-5Z`,
  macOS: `M16.8 1c.2 2.7-2 5-4.6 5.1C12 3.7 14 1.3 16.8 1Z
    M20.6 8.6c-1.7 1-2.5 2.4-2.5 4s1 3.3 3 4.2c-1 2.8-3 6.2-4.8 6.2
    -1.3 0-2-.9-3.8-.9s-2.6.9-3.9.9C6 23 3 17.4 3 13.1 3 9.2 5.3 6.8 8.2 6.8
    c1.6 0 3 1 4.1 1s2.6-1.1 4.5-1.1c1.5 0 2.9.7 3.8 1.9Z`,
  Windows: 'M1 1h10v10H1zM13 1h10v10H13zM1 13h10v10H1zM13 13h10v10H13z',
}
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
            aria-label={name === 'Windows' ? 'Windows (coming soon)' : name}
            aria-pressed={platform === name}
            title={name}
            onClick={() => setPlatform(name)}
          >
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="currentColor"
              fillRule="evenodd"
              aria-hidden="true"
            >
              <path d={platformIcons[name]} />
            </svg>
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
