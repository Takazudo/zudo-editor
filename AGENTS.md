# Working on Zudo Editor

Read README.md and docs/development.md first. Use Node from .node-version
and the exact pnpm in package.json. Run pnpm install --frozen-lockfile.
Keep public types in src/index.ts and src/document.ts independent of engine
classes. Keep src/internal private, update colocated tests and exercise
changes through packed fixtures. Run pnpm typecheck and pnpm test during
iteration, then pnpm check before integration. Review all archive files.
Use synthetic data only. Never check in generated output, add downstream
code, modify license status or publish as part of development.
