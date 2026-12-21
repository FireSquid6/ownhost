# Publishing Ownhost

Every pull request and push to `main` runs the [native builds](../.github/workflows/release.yml) without release permissions. GitHub-hosted Linux x64, Linux ARM64 and Apple Silicon runners build the executable, verify its architecture and check the CLI. Linux x64 also runs the installer fixtures, full Bun suite and the Chromium-backed release scenario. The macOS executable is ad-hoc signed, not Apple-notarized.

## Cut a release

1. Change `version` in the root `package.json` (without a `v`). The CLI and Nix package read this value. Update [release notes](release-notes.md) and verify the install instructions. Commit and push those changes to `main`.
2. Wait for **Binaries** and any **Documentation** deployment to pass for that commit. Do not tag an unreviewed commit or rely on generated local files.
3. On the clean, up-to-date commit run:

   ```sh
   tag="v$(node -p 'require("./package.json").version')"
   git tag -a "$tag" -m "Ownhost $tag"
   git push origin "$tag"
   ```

4. The tag push rebuilds the exact revision and checks that the tag matches the CLI version. Only after all builds pass does the publishing job create a GitHub Release with the three executables, both installers, MIT license, `SHA256SUMS`, release notes and GitHub-generated changes. `v0.*` and tags with prerelease suffixes are marked **prerelease**. The installer includes them; GitHub's `/releases/latest` endpoint does not.
5. Inspect `gh release view "$tag"` and test the [installer](installer.md) in a disposable home. For manual verification, download all assets into an empty directory and run `sha256sum -c SHA256SUMS` or `shasum -a 256 -c SHA256SUMS`.

A workflow dispatch builds without publishing. For a transient build failure, rerun the original failed tag workflow. If publishing stopped partway through, inspect any draft and its assets before retrying. Never silently move a published tag or replace a published binary; cut a new version.

## Documentation site

The [Documentation workflow](../.github/workflows/docs.yml) builds `site/` on changes to the site, installer or workflow. GitHub Pages must use **GitHub Actions** as the source. Pushes to `main` deploy; pull requests only build. The workflow copies `scripts/install.sh` and `scripts/install-proxy.sh` directly to the site root. Use Node 24 with `npm ci` and `npm run dev` in `site/` for local docs development. This workspace has its own lockfile; the product build uses Bun.
