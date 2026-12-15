# Maintaining the editor docs

Keep this private project separate from the editor. From this directory use
Node 26.13.1 and pnpm 12.26.0 with the nested workspace and lockfile.
Use Node 24.19.0 at the repository root for editor checks.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Stop the development server before validating the site.

```sh
pnpm check
pnpm build
pnpm check:html
pnpm check:site
pnpm package:production
pnpm preview
# In a second terminal in doc/, with Chromium installed via pnpm exec playwright install --only-shell chromium
node scripts/browser.mjs
```

The production command packages and dry-runs without credentials. Preview
repackages in preview mode and runs Workerd on localhost port 4321. Do not
reuse preview output for production. The Documentation workflow on main
deploys only with CF_WORKERS_DEPLOY=true and repository Cloudflare secrets.
Use main workflow dispatch to repeat validation and delivery after enabling.

Mirror src/content/docs in docs-ja with translated title, description and
body, identical numeric sidebar_position, paths and examples. Start headings
at h2 and use relative .mdx links. Keep the package-owned routes and theme.
Check both languages at 375 and 1280 pixels in both themes. Exercise examples
against the root packed fixtures. Verify registry availability before changing
installation advice. Root CHANGELOG.md owns releases. Never generate it here.
Preserve the approved artwork and OFL in brand/. Keep the site out of the
editor tarball and review the README-dependent digest after edits.

Cloudflare manages the zudo-editor.zudolab.dev binding outside CI. Omit
domains and routes from cloudflare.config.ts. Keep workersDev and previewUrls
false. The pinned cf 1.1.0 publishes custom domains and routes only for
nonempty lists. Before upgrading cf, verify against a mock API that the
prebuilt deploy makes no domain or route requests. Never force a deploy.
Keep the canonical URL in zfb.config.ts and the five production smoke checks.
