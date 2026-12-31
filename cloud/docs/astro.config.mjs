import { copyFile } from 'node:fs/promises';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

const legacyPages = process.env.OWNHOST_DOCS_TARGET === 'pages';

export default defineConfig({
  site: legacyPages ? 'https://firesquid6.github.io' : 'https://ownhost.dev',
  base: legacyPages ? '/ownhost' : '/docs',
  outDir: legacyPages ? './dist' : '../public/docs',
  trailingSlash: 'always',
  vite: { server: { strictPort: true } },
  integrations: [starlight({
    title: 'Ownhost',
    description: 'Run Minecraft Java servers on your own machine.',
    logo: { src: './src/assets/ownhost.svg', alt: '' },
    favicon: '/ownhost.svg',
    customCss: ['./src/styles/ownhost.css'],
    components: { ThemeSelect: './src/components/ThemeToggle.astro' },
    expressiveCode: { themes: ['gruvbox-dark-medium', 'gruvbox-light-medium'] },
    social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/FireSquid6/ownhost' }],
    sidebar: [
      { label: 'Get started', items: ['install', 'first-server'] },
      { label: 'Manage servers', items: ['software', 'templates', 'cli'] },
      {
        label: 'Backups and networking',
        items: ['backups', 's3-backups', 'managed-relay', 'proxy', 'networking'],
      },
      'troubleshooting',
    ],
  }), {
    name: 'ownhost-installers',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        for (const script of ['install.sh', 'install-proxy.sh']) {
          await copyFile(new URL(`../../scripts/${script}`, import.meta.url), new URL(script, dir));
        }
      },
    },
  }],
});
