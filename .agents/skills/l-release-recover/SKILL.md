---
name: l-release-recover
description: Reconcile a PR, run ID or version and resume only authorized incomplete work.
disable-model-invocation: true
---

Start with node scripts/release-plan.mjs status and RELEASE.md. Resolve the
input to the original PR, frozen SHAs, destination, authorization, version,
artifact digest and workflow attempts from GitHub, registry and deploy
readbacks. Reconstruct the round ledger per target. Default to report only.
Stop on missing access, ambiguous ownership, drift or provenance mismatch.
Re-query uncertain registry results read-only then park if unresolved.
Never redispatch an uncertain publish or rerun a publisher, move tags or
republish. Already delivered means verify and skip. Retry a transient
validation once at unchanged head and base only with authorization.
Use fresh audit, tests and review for source fixes, a corrective PR after
merge and a new version for changed published bytes. Follow RELEASE.md
only for confirmed remaining authorized steps. For sync failure retry
only sync against current develop.
