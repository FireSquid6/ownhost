import type { NextConfig } from 'next';

export default {
  // The Starlight pages use directory-relative links.
  skipTrailingSlashRedirect: true,
  async redirects() {
    // Next appends an optional slash to route patterns; anchor before it to avoid a loop.
    return [
      { source: '/docs:bare($)', destination: '/docs/', permanent: true },
      { source: '/docs/:slug([a-z0-9-]+$)', destination: '/docs/:slug/', permanent: true },
    ];
  },
  async rewrites() {
    return {
      afterFiles: [
        { source: '/docs/', destination: '/docs/index.html' },
        { source: '/docs/:slug([a-z0-9-]+)/', destination: '/docs/:slug/index.html' },
      ],
    };
  },
} satisfies NextConfig;
