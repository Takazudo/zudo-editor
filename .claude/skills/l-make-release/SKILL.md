---
name: l-make-release
description: Inspect, rehearse or deliver a requested stable Zudo Editor release through protected Linux CI and npm trusted publishing.
---

Read RELEASE.md and docs/development.md. Follow RELEASE.md as authority.
Start with `node scripts/release-plan.mjs status`, current main, open PRs,
registry versions, latest and known staged versions. Report conflicts.

Default to status. For tests run the disposable rehearsal and report its
diff, hashes, both consumer results and clean status. Never ship simulated
bytes. Respect explicit preparation-only or handoff boundaries.

For an explicit stable release request, carry the selected version through
the reviewed source PR, required checks, authorized merge and exact-main
dry-run. Inspect the downloaded archive and evidence. With matching bytes,
green current main and configured trust, dispatch publish once as documented.
No additional routine approval or npm stage is needed. Watch both jobs and
verify public latest, integrity and provenance before reporting delivery.
Stop on drift, permission failures or uncertainty. Reconcile read-only.
Never retry an ambiguous publish, edit trust, move tags, create GitHub
Releases or act on older staged candidates.
