import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  site: 'https://firesquid6.github.io',
  base: '/ownhost',
  trailingSlash: 'always',
  integrations: [starlight({
    title: 'Ownhost',
    description: 'Run Minecraft Java servers on your own machine.',
    logo: { src: './src/assets/ownhost.svg', alt: '' },
    favicon: '/ownhost.svg',
    customCss: ['./src/styles/ownhost.css'],
    components: {
      ThemeProvider: './src/components/DarkTheme.astro',
      ThemeSelect: './src/components/NoThemeSelect.astro',
    },
    social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/FireSquid6/ownhost' }],
    sidebar: [
      { label: 'Get started', items: ['install', 'first-server'] },
      { label: 'Manage servers', items: ['software', 'templates', 'cli'] },
      { label: 'Backups and networking', items: ['backups', 's3-backups', 'proxy', 'networking'] },
      'troubleshooting',
    ],
  })],
});
