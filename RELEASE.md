# Zudo Editor release rehearsal

Only the dry run is ready. The package is private at 0.0.0. There is no
license grant, active publishing setup or adoption decision. Do not set up
trust yet. The public registry returned E404 at preparation time. This
establishes absence of a public record, not permission to use the scope.

## Rehearse

Use a clean main checkout after the CI push run succeeds. In GitHub Actions
select **Editor release rehearsal**, branch main, mode **dry-run**, the
full 40-character current main commit and exactly 0.0.0. Leave rehearsal ID and digest
empty. The equivalent command from a synchronized checkout is

```sh
gh workflow run publish-zudo-editor.yml --ref main -f mode=dry-run -f revision="$(git rev-parse HEAD)" -f version=0.0.0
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
The candidate digest covers editor.tgz. Compare the latter only across
builds with matching file modes. GitHub uses 0644 for package files.

## Owner decisions before any real release

1. Verify control of @takazudo, publisher and reviewer roles and account
   2FA. Decide licensing explicitly (MIT proposed), version, release notes
   and public access. Protect main and the workflow against unauthorized
   edits and ref dispatches, including other branches. Require independent
   review and CI. No protected environment or branch policy was configured
   during preparation. Do not rely solely on a workflow filename to restrict
   the ref.
2. In a separate reviewed change supply the approved license and version,
   explicit private false, and matching source and packed release metadata.
   Review scripts/pack-lib.mjs, its inventory and private-only assertions,
   consumer expectations and tests together. The current packer intentionally
   emits private candidates only. Preserve the API and five peer ranges.
   Use repository.url `git+https://github.com/Takazudo/zudo-editor.git`,
   registry `https://registry.npmjs.org` and access public. Rehearse again.
3. If there is still no public package, confirm the name is available to the
   owner. OIDC alone cannot create the trust binding for a nonexistent name.
   After authorization a maintainer using a local npm session can run
   `npm stage publish ./editor.tgz --access=public --registry=https://registry.npmjs.org --ignore-scripts`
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
