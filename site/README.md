# Ownhost documentation

This is a standalone Astro Starlight site. With Node.js 24, from `site/`:

```sh
npm ci
npm run build
npm run preview
```

Open `http://localhost:4321/docs/` for the preview. Edit guides under `src/content/docs/`. Use directory-relative links within guides and Starlight slugs in the sidebar.

The Next build runs `cloud/scripts/build-docs.mjs` to build the docs for `https://ownhost.dev/docs/` into `cloud/public/docs/`. GitHub Pages still builds the same site for `https://firesquid6.github.io/ownhost/` with `OWNHOST_DOCS_TARGET=pages npm run build`. Set the same variable when previewing that build. Both builds include `install.sh` and `install-proxy.sh` at the docs root; the standalone build writes to `site/dist/`.
