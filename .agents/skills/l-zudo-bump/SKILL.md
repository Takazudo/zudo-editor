---
name: l-zudo-bump
description: Plan first-party updates or explicitly apply reviewed dependency changes.
disable-model-invocation: true
---

Run node scripts/agent-workflows/resolve-bumps.mjs with all supplied exact
package names or all (default), --json and --dry-run as requested. Review
the plan. Resolve holds and confirm graduation separately. Never install,
copy, edit pins or commit in dry-run. Only after explicit approval use
--apply --review=PLAN_DIGEST with identical filters. For a composite run
use its one in-memory plan instead of invoking the resolver again.

Compare published notes and package diffs for user impact. Review peers,
catalogs, overrides, templates, ZUDO_DEPS_PINS.md if present and generated
or vendored assets even on no change. Adapt affected consumers and
co-version pins together. Keep fixture upgrades separate. At each changed
root use its pinned Node and pnpm install, verify frozen reinstall and
follow applicable AGENTS.md checks. Record old/new, reasons, tests and
open questions. No release implied.
