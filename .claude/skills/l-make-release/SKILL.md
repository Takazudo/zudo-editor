---
name: l-make-release
description: Inspect Zudo Editor release status, simulate a version bump, or prepare a separately approved release proposal. Use for /l-make-release and release planning.
---

Read RELEASE.md (authority) and docs/development.md. Work from the repository
root. Default to `node scripts/release-plan.mjs status`. Report branch, SHA,
cleanliness, version, Unreleased notes and public registry state. Check open
release PRs. A placeholder cannot establish the private queue state.

For an explicit test, follow **Version proposals** in RELEASE.md. Use patch
only as an example simulation. Report the inspected diff, SHA, archive hash,
consumer results and final status. Never commit simulated output.

For a real proposal require owner selection, confirmed queue status, reviewed
notes and fresh main. Use the Ubuntu CI proposal and a normal reviewed source
PR. Stop on ambiguity or drift. Never infer merge or submission permission.
Hand off the exact merged revision for a separate dry-run, archive review,
protected staging and maintainer approval. Do not publish, promote, tag,
create releases or change trust.
