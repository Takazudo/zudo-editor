# Working on Zudo Editor

Read README.md and docs/development.md first. Use Node from .node-version
and the exact pnpm in package.json. Run pnpm install --frozen-lockfile.
Keep public types in src/index.ts and src/document.ts independent of engine
classes. Keep src/internal private, update colocated tests and exercise
changes through packed fixtures. Run pnpm typecheck and pnpm test during
iteration, then pnpm check before integration. Review all archive files.
Use synthetic data only. Never check in generated output, add downstream
code, modify license status or publish as part of development.

## Routing and local procedures

Until develop exists use main for the migration. After cutover branch ordinary
work from develop and target develop, including main back-sync. Only reviewed
release rounds and authorized production corrections target main. Require
current verify and validate on both. Main pushes can deploy docs. Neither
a merge nor a version edit authorizes npm publication. Follow RELEASE.md
for status first, owner decisions, protected Linux rehearsal and delivery.
In doc/ also follow doc/AGENTS.md and its separate runtime and frozen install.
Both roots enforce 24 hours except @takazudo/*. Preserve strict peers and
build permissions. Do not apply workspace policy edits to fixture consumers.

Invoke explicitly. Codex and Grok Build Agents Window use .agents directly.
Clients without discovery should open the corresponding repository file.

- .agents/skills/l-release/SKILL.md (legacy l-make-release)
- .agents/skills/l-release-audit/SKILL.md
- .agents/skills/l-release-recover/SKILL.md
- .agents/skills/l-zudo-bump/SKILL.md
- .agents/skills/l-deps-bump/SKILL.md

Read common instructions once per scope. Run
`node scripts/agent-workflows/check.mjs` (add --write to regenerate entries)
and `node --test scripts/agent-workflows/contract.test.mjs` before pushing.
