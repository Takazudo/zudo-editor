# ADR 1 · Keep a small DOM boundary

Accepted for the foundation. A single ESM package owns text editing.
src/index.ts mounts the private CodeMirror adapter and defines the public
contract. src/internal contains document differencing, view synchronization,
list keys and hanging indent. The document entry reaches only pure text
code. Consumers own application state, search, styling, routing, persistence
and conflict policy. Frameworks remain in fixtures.

Use applyExternal for same-identity changes. Destroy and remount on a new
identity to isolate selections, callbacks and history. Hosts needing a view
pool should first specify how document state is detached, restored and
invalidated, including cancellation of stale async callbacks.

## Incremental adoption

1. Trial Composer with continue-markup and tokenClasses alongside default
   checks. In a prior comparison 21 of 40 formatting cases differed in
   redo selection. The library restores the explicit post-format selection.
   Ordinary replace followed by setSelection can yield a mapped range.
   Verify toolbar commands individually before switching.
2. Migrate the original text host behind a reversible adapter using the
   same tested package. Freeze its old workspace implementation for rollback,
   direct changes here, then remove the old packages only after parity,
   consumer approval and a rollback window.
3. Doc Cloud retains EditorView and swaps EditorState per page. The synthetic
   Preact fixture remounts. Its success covers isolation, hydration without
   autosave, external updates and read-only panes. Full adoption requires a
   lifecycle design and separate Vim, diagnostics, link and paste/drop trials.

## Deferred capabilities

Start with versioned UTF-16 ranges for diagnostics and decorations, with
explicit mapping or invalidation on edits. Next consider named keyboard
commands with priority, handled status and composition/read-only guards.
Offer cancellable link activation and paste/drop intents with normalized
text and host validation. Evaluate attach, suspend, restore and dispose
against parallel histories before introducing state reuse. Prototype each
capability independently with an opt-in host, tests and a removal path.
Keep raw extensions, view objects and engine-specific keymaps internal.
