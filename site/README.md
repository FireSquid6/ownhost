# Ownhost documentation

This is a standalone Astro Starlight site. With Node.js 24, from `site/`:

```sh
npm ci
npm run build
npm run preview
```

Open `http://localhost:4321/ownhost/` for the preview. Edit guides under `src/content/docs/`. The site is built for the GitHub Pages project path `/ownhost/`; use directory-relative links within guides and Starlight slugs in the sidebar.

Astro writes `dist/`. The Pages workflow supplies `dist/install.sh` by copying `scripts/install.sh` after the build. The standalone preview does not include the installer unless that step has run.
