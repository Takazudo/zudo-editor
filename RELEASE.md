# Stable npm releases

The first public target is 0.1.2. Leave the staged 0.1.0 and 0.1.1
candidates untouched. The 0.0.0-stage placeholder is not a stable release.
A public lookup cannot enumerate a private queue.

## Authority and setup

A request to release a specific stable version authorizes the shared
`l-release` (formerly `l-make-release`) procedure through direct publication unless the request
limits the scope. A status check, rehearsal, PR or push alone never does.
There is no recurring npm stage approval. Only a manual workflow dispatch
in publish mode can write. Never publish from a local checkout.

The owner configures npm Trusted Publisher for @takazudo/zudo-editor,
GitHub owner Takazudo, repository zudo-editor, workflow filename
`publish-zudo-editor.yml` under .github/workflows, environment blank.
Enable **Allow npm publish**. Leave **Allow npm dist-tag** disabled.
No token fallback, local credentials or macOS runner is required.
Protect workflow changes and dispatch access, including on other branches.
Keep main protected with a required PR, current verify and validate checks
and no administrator bypass. Restrict who can push workflow changes.
A filename binding alone does not restrict the Git ref.

## Version proposals

1. Check clean status with `node scripts/release-plan.mjs status`. Inspect
   open PRs, Unreleased notes, known pending versions and
   `npm view @takazudo/zudo-editor versions dist-tags --json`. Stop on
   unknown registry state or conflicts. Follow the
   [version policy](docs/development.md#change-and-release-policy).
2. PR CI simulates a patch in a disposable Linux clone. After development
   setup repeat with `node scripts/release-plan.mjs rehearse "$revision" "$base" patch`.
   Never commit simulation output or publish its tarball.
3. For a real proposal use Actions → CI → Run workflow on main with its
   full revision, current base and patch, minor, major or explicit stable
   X.Y.Z. This requires real Unreleased notes. Verify the three-day
   proposal-RUN-ATTEMPT artifact against the logged patch hash and revision.
   Apply only on the frozen release branch after git apply --check and a fresh audit of all included changes.
   Alternatively commit the notes on the release branch and run
   `node scripts/release-plan.mjs prepare "$(git rev-parse HEAD)" "$base" "$choice"`
   there. Review the manifest, changelog, two fixture locks and guides.
4. Run pnpm check and open a normal reviewed source PR. Merge under branch
   policy and require both main push workflows to succeed at the merged SHA.

## Exact-main dry-run

Use GitHub-hosted Ubuntu 24.04, Node 24.19.0, pnpm 12.26.0 and
integrity-pinned npm 11.21.3. From a synchronized clean main checkout run

```sh
revision=$(git rev-parse HEAD)
version=$(node -p "require('./package.json').version")
gh workflow run publish-zudo-editor.yml --ref main -f mode=dry-run \
  -f revision="$revision" -f version="$version"
```

Wait for the exact dispatch. Require successful preparation and skipped
publication. Download editor-RUN-1 within three days. Verify evidence.json
against the workflow run ID, SHA, version, main CI run, inventory, both
packed Chromium results and editor.tgz SHA-256. The artifact ZIP has its
own digest. Use the tarball digest below. A dry-run-only request ends here.

## Direct publication

For an authorized release set rehearsal to that successful dry-run ID
and digest to its verified lowercase tarball SHA-256. Dispatch once.

```sh
gh workflow run publish-zudo-editor.yml --ref main -f mode=publish \
  -f revision="$revision" -f version="$version" \
  -f rehearsal="$rehearsal" -f digest="$digest"
```

Read-only preparation repeats the checks and compares the archives byte
for byte. Only the isolated publisher has OIDC write permission. It checks
the current main, evidence, archive and public registry again. The version
must exceed all prior stable versions. Only the bootstrap placeholder is
ignored. npm publishes the exact archive with public access, provenance
and --tag latest in one operation. No separate tag permission is needed.

Require successful publish and readback steps. Verify registry version,
latest, SHA-512 integrity and SLSA subject, workflow and revision. These
are metadata checks, not independent signature verification. Record the
public evidence before closing delivery. If any outcome is ambiguous,
including propagation delay, stop and reconcile with read-only registry
queries and the run log. Never retry publication or move latest to repair
a mismatch. Keep consumers pinned to known-good bytes for rollback and
prepare a reviewed forward fix at a new version if needed.

## Round ledger and routing after cutover

Start with the status step above, even after interruption. Fetch origin,
check the default and protections, open and merged release PRs, remote
release branches, pending runs, known stages and published provenance.
Use the release PR description as the durable ledger. Before a PR exists,
reserve the single shared release branch refs/heads/release/editor by
creating it at current main via GitHub create-ref (create only). On conflict
read the existing round and hand off to its operator. Never force update,
race a second dispatch or treat an abandoned reservation as permission.
If the branch survives a completed round, have its owner retire it first.
Use one operator per repository and destination, including through sync.
Record frozen main and develop SHAs, requested scope and owner authorization,
PR head/base and run IDs, accepted SHA, archive digests, previous and new
delivery evidence, skipped targets with reasons and sync status separately.
Use only public evidence in public records.

For an authorized round branch locally at that main SHA, inspect the log
and diff to the captured develop SHA and merge that exact SHA with
git merge --no-ff. Stop on extras outside a narrow request, conflicts,
unknown delivery history or missing develop. Leave later work on develop.
Push normally to the reservation. Compare against the last verified npm
provenance revision and last successful actual site deployment separately.
Skip npm for tooling/site-only work. Main push may still deploy the site.
Audit before edits and after every amendment. Repair notes and bilingual
guides here. Use local prepare on this topic for combined changes (a main
proposal cannot see unmerged notes). Keep the docs consumer on a published
version until a separate reviewed adoption. Follow the version policy above.
Open the release PR to main. Require full PR verification including Linux
rehearsal and documentation validation, approvals and current protections.
Check actual jobs and steps, never infer success from skipped checks, labels
or commit markers. Reaudit and renew evidence on every head (including bots)
or base change. Merge with a merge commit only when authorized.

Reconcile the accepted merge SHA and both main push runs before the
exact-main procedure above. Use explicit main refs for all dispatches,
even when develop is the default. For site delivery verify deployment step
success, all five smoke paths and changed URLs in both languages. A disabled
or skipped deploy is not delivery. Record a hold if required. After delivery
open a normal sync PR from accepted main to current develop, preserving
later commits. Check ancestry and both jobs again. Never publish on sync.

For a read-only cross-check pipe a JSON snapshot to
`node scripts/agent-workflows/round.mjs`. See the release example in
scripts/agent-workflows/contract.test.mjs. Use the reviewed head and base,
actual job and audit outcomes, currentMain and accepted SHA. Mark an npm
destination absent only after confirming no prior submission or pending
run and registry absence. Mark unknown on any doubt. A returned destination
identifies the next candidate for manual verification under the gates above,
never permission to publish. The helper neither claims a branch nor dispatches.

Use full Git SHAs throughout. Before preparation only, an authorized operator
can use the exported claim helper with a create-only GitHub ref adapter
that throws on conflicts, transport failures or uncertain responses. Stop
on hold and read the existing reservation. The CLI remains read-only.

For a prepared round capture head, base and frozenDevelop independently in
both approval and evidence. Require explicit approved=true under the
existing authorization policy and the complete approved destinations list
of unique package names and versions. Match deliveries one-to-one, including
verified and intentionally skipped packages. Never infer absence from a
missing row. After merge, record the same three SHAs in merge from the
reviewed PR and ancestry, its accepted revision in merge.revision and the
actual shared main push check SHA in pushSha. Reject inconsistent records.
Never relabel old approvals or check results when the PR changes.
