---
name: l-release-audit
description: Review a proposed or final delivery diff without writing.
disable-model-invocation: true
---

Read RELEASE.md and docs/development.md. Take the supplied SHA or PR and
resolved previous delivery SHA per target. Inspect git diff and git log,
packed inventory, caller usage and changed routes. If facts are missing
report a hold. Do not edit, install, dispatch or post.

For each changed export, peer, default, keyboard/history behavior and
migration map file and line evidence to README, both doc/src/content/docs
and docs-ja, examples, templates, skills, consumer fixtures and root
CHANGELOG.md. Report gaps, user impact, suggested corrections and justified
non-applicable surfaces. Give combined semver and separate npm/site decisions.
Repeat against the final head and current base after edits or bot changes.
