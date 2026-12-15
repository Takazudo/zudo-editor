# Zudo Editor release rehearsal

The owner selected MIT and public 0.1.0 for the bootstrap candidate.
Registration and promotion require separate owner action. Do not set up
trust yet. The public registry returned E404 at preparation time. This
establishes absence of a public record, not permission to use the scope.

## Rehearse

Use a clean main checkout after the CI push run succeeds. In GitHub Actions
select **Editor release rehearsal**, branch main, mode **dry-run**, the
full 40-character current main commit and exactly 0.1.0. Leave rehearsal ID and digest
empty. The equivalent command from a synchronized checkout is

```sh
gh workflow run publish-zudo-editor.yml --ref main -f mode=dry-run -f revision="$(git rev-parse HEAD)" -f version=0.1.0
```

The dispatch checks the current main SHA, the latest CI push result for it,
source identity and registry. Re-runs require a new dispatch. Preparation
has read-only access and no OIDC. It runs types and tests, builds one
candidate, validates its export and peer boundaries and installs those
bytes in both isolated Chromium hosts. It never calls a registry write
command. Ordinary CI remains independent. Locally use the setup in
[development](docs/development.md) and run `pnpm release:dry` from a
clean checkout for the candidate and consumer checks only.

Download the immutable editor-RUN-ATTEMPT artifact within three days.
Verify the SHA-256 of editor.tgz against the job log and evidence.json,
review the package inventory, name, version, revision, CI run ID and both
passing entries. The GitHub artifact digest covers the transport archive.
The candidate digest covers editor.tgz. The packer normalizes all staged files to 0644.

## Owner decisions before any real release

1. Verify control of @takazudo, publisher and reviewer roles and account
   2FA. Confirm license, version, release notes and public access.
   Protect main and the workflow against unauthorized
   edits and ref dispatches, including other branches. Require independent
   review and CI. No protected environment or branch policy was configured
   during preparation. Do not rely solely on a workflow filename to restrict
   the ref.
2. Review and integrate the exact source change on canonical main before
   registration. Compare the approved archive with the main rehearsal and
   record its revision, SHA-256 and SHA-512 integrity. Use the verified
   tarball directly. Never publish the checkout or a private 0.0.0 build.
   Preserve the API and five peer ranges.
   Use repository.url `git+https://github.com/Takazudo/zudo-editor.git`,
   registry `https://registry.npmjs.org` and access public. Rehearse again.
3. If there is still no public package, confirm the name is available to the
   owner. OIDC alone cannot create the trust binding for a nonexistent name.
   After authorization a maintainer using a local npm session can run
   `npm stage publish ./takazudo-zudo-editor-0.1.0.tgz --access=public --registry=https://registry.npmjs.org --ignore-scripts`
   on the reviewed release bytes. This creates the package record and queues
   a version. Installation waits for approval. Never store a CI token.
   Local bootstrap does not establish Actions provenance.
4. Use `npm stage list @takazudo/zudo-editor --json`, inspect the stage ID
   with `npm stage view`, download and compare bytes and metadata. A maintainer
   must approve with 2FA using `npm stage approve <stage-id>` or reject with
   `npm stage reject <stage-id>`. Check access, version and intended tag first.
   Do not stage an existing or queued version. npm enforces uniqueness across
   both sets atomically. The CLI list command needs maintainer access and
   does not itself exchange Actions OIDC credentials. The workflow checks
   public versions, relies on registry rejection for queued collisions and
   never retries a submission. Resolve an uncertain outcome in the queue.
5. Only when ready for the next authorized version, configure npm package
   settings → Trusted Publisher → GitHub Actions. Owner **Takazudo**,
   repository **zudo-editor**, workflow **publish-zudo-editor.yml** located at
   `.github/workflows/publish-zudo-editor.yml`. Leave Environment empty for
   this workflow. Select stage-only access, with direct publishing and
   dist-tag management disabled. Complete the first successful trusted
   publish within **two days**. Allow time for promotion and confirm validation
   in npm settings. Delete and recreate expired trust if necessary.

## Future stage-only submission

Use GitHub-hosted ubuntu-24.04, Node 24.19.0, integrity-checked npm 11.21.3
and pnpm 12.26.0 for preparation. After review of a fresh dry run, a
maintainer dispatches **stage** with the successful dry-run ID, same main SHA, version and approved
archive SHA-256. The new preparation must reproduce it and pass again.
The isolated stage job has only contents read and OIDC write. It downloads
the current run's artifact by ID, validates its evidence hash, run, revision,
inventory, release manifest and archive digest, rechecks main and the public
registry, and invokes npm stage publish with provenance on the verified
tarball. There is no rebuild in that job. No push, merge or tag triggers it.

Before 2FA promotion inspect staged provenance and compare bytes. After
approval verify npm view for the exact version, dist.integrity (SHA-512),
dist.attestations, repository and dist-tags. Compare the downloaded registry
tarball and use npm audit signatures in a clean consumer. Check that the
provenance points to this workflow and commit. Stop on mismatch, reject
pending work, investigate and revoke trust if compromised. For an already
promoted regression pin the last good consumer version and follow the
[rollback policy](docs/development.md). Publication does not migrate users.

See [npm trusted publishers](https://docs.npmjs.com/trusted-publishers/),
[staged publishing](https://docs.npmjs.com/staged-publishing/) and
[GitHub's package creation announcement](https://blog.github.com/changelog/2026-10-02-npm-staged-publishing-now-supports-creating-new-packages/).

## Version proposals

The shared `l-make-release` skill follows this section. All builds, version
preparation, archive checks and stage submission run on GitHub-hosted Ubuntu.
There are no native carriers or Mac prerequisites. One-time trusted publisher
setup and individual npm maintainer 2FA approval remain separate owner steps.

1. Inspect current main, open release PRs, CHANGELOG.md and the public registry
   (`npm view @takazudo/zudo-editor versions dist-tags --json`). Treat lookup
   errors as unknown. A public 0.0.0-stage placeholder does not identify a
   queued version. Before real preparation have the maintainer verify the
   queue, rule out reuse and explicitly select a version under the
   [version policy](docs/development.md#change-and-release-policy).
2. Every PR runs CI on the proposed merge revision. It simulates a patch in
   a disposable clone, using synthetic notes only when Unreleased is empty.
   The log records the diff, SHA-256 and both packed Chromium checks.
   To repeat on Linux after development setup, use the clean status output
   to supply the expected revision and base.

   ```sh
   node scripts/release-plan.mjs status
   node scripts/release-plan.mjs rehearse "$revision" "$base" patch
   ```

3. For a separately authorized proposal, first land reviewed Unreleased
   notes. In Actions select **CI → Run workflow**, main, its full SHA,
   current version and `patch`, `minor`, `major` or an increasing stable X.Y.Z.
   This runs `propose` and requires real notes. Review the three-day
   proposal-RUN-ATTEMPT artifact against the logged patch digest and SHA.
   Discard it if main moved. Only the manifest, changelog and two local
   tarball versions in fixture locks should change. PR simulations are
   test evidence only. Neither path pushes or grants submission authority.
4. On a fresh topic branch at that SHA in a hosted Linux workspace, inspect
   the patch, run `git apply --check proposal.patch` then `git apply proposal.patch`
   (keep the patch outside the checkout). Alternatively generate the same
   edits with `node scripts/release-plan.mjs prepare "$revision" "$base" "$choice"`.
   Review bootstrap wording and version examples, run `pnpm check`, and open
   a normal source PR with the approved changes. Require review and green CI.
5. After authorized merge and main CI, use **Rehearse** above with the
   actual merged version in place of the bootstrap example. Only that
   exact-main dry-run can supply the reviewed archive for a separately
   authorized protected stage. Promotion still requires maintainer 2FA.
