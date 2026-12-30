import type { NextConfig } from 'next';

export default {
  // The Starlight pages use directory-relative links.
  skipTrailingSlashRedirect: true,
  async redirects() {
    if (process.env.NODE_ENV === 'development' && process.env.OWNHOST_DEV_DOCS) {
      const docs = 'http://127.0.0.1:4321/docs';
      return [
        { source: '/docs', destination: `${docs}/`, permanent: false },
        { source: '/docs/:slug([a-z0-9-]+)', destination: `${docs}/:slug/`, permanent: false },
      ];
    }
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
