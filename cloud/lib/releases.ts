import { gt, valid } from 'semver'
import { z } from 'zod'

export const releasesUrl = 'https://github.com/FireSquid6/ownhost/releases'

const releases = z.array(
  z.object({
    tag_name: z.string(),
    draft: z.boolean(),
    prerelease: z.boolean(),
    assets: z.array(z.object({ name: z.string() })),
  }),
)

export function latestRelease(data: unknown) {
  let latest: z.infer<typeof releases>[number] | undefined
  for (const release of releases.parse(data)) {
    const tag = release.tag_name
    if (release.draft || !valid(tag)) continue
    if (!latest || gt(tag, latest.tag_name)) latest = release
  }
  if (!latest) return null
  return {
    tag: latest.tag_name,
    prerelease: latest.prerelease,
    assets: latest.assets.map((asset) => asset.name),
  }
}

export async function getRelease() {
  try {
    // GitHub's /latest excludes prereleases, which the Ownhost installer includes.
    const response = await fetch('https://api.github.com/repos/FireSquid6/ownhost/releases?per_page=100', {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) throw new Error(`GitHub returned ${response.status}`)
    return latestRelease(await response.json())
  } catch (error) {
    console.warn('Could not load Ownhost downloads:', error)
    return null
  }
}
