---
name: l-release
description: Inspect, rehearse or ship an explicitly authorized stable editor round.
disable-model-invocation: true
---

Start with node scripts/release-plan.mjs status. Read RELEASE.md in full
and docs/development.md. Default to read-only status. Reconcile existing
rounds first via l-release-recover. For a rehearsal use the disposable
Linux procedure and report patch, hashes, both consumers and clean status.
Never ship simulated bytes. Respect preparation-only and handoff limits.

Only on an explicit shipping request follow the round ledger in RELEASE.md,
invoking l-release-audit before and after edits. Use the reviewed merge
and exact-main dry-run, inspect the downloaded bytes and dispatch protected
publication once within authority. No extra routine approval or npm stage.
Observe both jobs and verify latest, integrity and provenance. Never edit
trust, move tags, create GitHub Releases or touch old staged candidates.
On uncertainty stop writes and use l-release-recover.
