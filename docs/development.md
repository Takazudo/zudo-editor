# Development and compatibility

Use Node 24.19.0 and pnpm 12.26.0. On Linux with browser system dependencies
installed, run from a clean checkout

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
pnpm pack:candidate
pnpm exec playwright install --only-shell chromium
pnpm verify:pack
pnpm check
```

Use `pnpm pack:private` only for a private 0.0.0 development build.
The public verification lane rejects that archive.

The final command combines types, lightweight tests, build and packed
verification. Linux CI installs browser dependencies with --with-deps.
The test suite includes 52 document lifetimes across two panes, 1,200 seeded
operations, formatting, Unicode, accessibility and packaging faults.
Production entry points compile with NodeNext. Packing compiles into a fresh
directory, follows JS and declaration imports and ships only reachable files.
Verification compares two clean archive digests, injects broken exports and
missing peers, then exercises both hosts against one candidate.

Use `pnpm fixture:composer` or `pnpm fixture:doc-cloud` for one host.
To test an existing trusted local build, run
`pnpm verify:pack --tarball ./editor.tgz`. The printed work directory
must be outside this checkout. It contains verify-report.json, per-browser
checks, geometry, screenshots, logs and installed consumers. To experiment,
run `pnpm exec vite` in a generated consumer directory. Change committed
fixture sources and rebuild to keep a regression. Remove disposable work
directories after reviewing evidence.

| Host | pnpm | TypeScript | Vite | Integration |
| --- | --- | --- | --- | --- |
| Composer | 11.5.2 | 6.0.3 | 8.4.0 | controlled value and formatting |
| Doc Cloud | 12.26.0 | 5.9.3 | 7.3.8 | Preact 10.29.8 panes and hydration |

Each fixture.json pins its host matrix. The harness copies editor.tgz and
replaces exactly one SHA-512 integrity in a temporary lockfile. All registry
resolutions remain frozen. For deliberate upgrades, regenerate in that
isolated consumer using the pinned pnpm with install --lockfile-only
--no-frozen-lockfile, review dependency and integrity changes, copy the
lock back and run both profiles. One intentionally incomplete peer probe
uses fresh resolution solely to demonstrate strict rejection.

Keep CodeMirror peers external within major 6. Floors are commands 6.10.4,
lang-markdown 6.5.0, language 6.12.4, state 6.7.1 and view 6.43.8.
Do not raise a floor silently. The profiles sample combinations, including
lang-markdown 6.5.2 and 6.5.3. Unit tests use 6.5.0. Require one installation
per peer in graph, resolver and bundle, runtime state/view identity, public
NodeNext and bundler types and rejection of deep imports.

The `./code` entry depends on `@codemirror/lang-javascript@^6.2.5`,
`@codemirror/lang-css@^6.3.1` and `@lezer/highlight@^1.2.5`. Do not raise
the view floor to pull those in. They must resolve to the same view,
language, state and `@lezer/common` as the required peers. Packed fixture
locks record that graph; regenerate both locks when those ranges change.

Linux Chromium exercises real key events and synthetic input at desktop,
with populated and empty rendering at 1280 and 375 CSS pixels in both
themes. Compare matching PNG and JSON files across trusted builds. Narrow
screens and inserted Japanese strings cannot establish device keyboard,
native IME, Vim or Mac WebKit acceptance.

## Change and release policy

Record user-visible changes in CHANGELOG.md. Treat exports, ranges, options,
keyboard defaults, token names and history semantics as contracts. During
0.x reserve minor increments for breaking changes and patches for compatible
fixes. From 1.0 use major for breaking changes, minor for additions and
patch for fixes. Before any release secure owner decisions on license,
version and access, review the diff and inventory, test the exact archive,
record its digest and check consumer rollback. Keep the prior known-good
archive pinned for recovery. If a future release regresses, stop promotion,
revert consumers to the known-good version, deprecate the bad version as
appropriate and ship a reviewed forward fix with a new version.
