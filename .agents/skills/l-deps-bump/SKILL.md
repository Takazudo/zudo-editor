---
name: l-deps-bump
description: Plan combined native advisory remediation and routine dependency updates.
disable-model-invocation: true
---

Run node scripts/agent-workflows/resolve-bumps.mjs --composite with the
supplied filters and flags. This inventories once, runs pnpm audit --json
per root and includes l-zudo-bump once. Follow its review instructions
without rerunning it. Compare advisory ranges with published remediation
versions and available third-party patch/minor releases. Record each
candidate, impact and reason. Reconcile peers and first-party proposals
into one reviewed plan per lock root. Hold network/auth failures, majors
and conflicts. No forced fixes, blanket overrides or policy relaxation.
Preserve narrow exceptions. Never use npm install in these workspaces.

Default to reporting. Dry-run ends here with no file or install action.
Only on explicit approval edit the reviewed set together once per root,
install and test per l-zudo-bump. Compare final pnpm audit --json reports
with baseline using the same registry. Record residual advisories,
exceptions, errors and test outcomes separately. No release implied.
