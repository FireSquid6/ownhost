import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig(({ command }) => ({
  plugins: [tailwindcss(), command === 'build' && viteSingleFile()],
  build: {
    rollupOptions: {
      onwarn(warning, warn) {
        // This dashboard is entirely client-side; React Server Component boundaries don't apply.
        if (
          warning.code === 'MODULE_LEVEL_DIRECTIVE' &&
          warning.id?.includes('/node_modules/@tanstack/react-router/') &&
          warning.message.includes('"use client"')
        ) return
        warn(warning)
      },
    },
  },
  server: {
    host: '127.0.0.1',
    strictPort: true,
    proxy: { '/api/': { target: 'http://127.0.0.1:8787', ws: true } },
  },
}))
