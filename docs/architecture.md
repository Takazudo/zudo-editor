# ADR 1 · Keep a small DOM boundary

Accepted for the foundation. A single ESM package owns text editing.
src/index.ts mounts the private CodeMirror adapter and defines the public
contract. src/internal contains document differencing, view synchronization,
list keys and hanging indent. The document entry reaches only pure text
code. Consumers own application state, search policy, styling, routing, persistence
and conflict policy. Frameworks remain in fixtures.

Use applyExternal for same-identity changes. Use switchDocument on a new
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

## ADR 2 · Document sessions and optional tools

An opaque identity change installs a fresh state on the existing view.
The root, scroll container and editable element retain their listeners.
The state swap rebuilds document plugins, history and selection. The host
can supply a position and keeps ownership of any position cache. Each lifetime gets an AbortSignal. Hosts check it before applying
async results and own conflict handling within the same lifetime. An echo
produces no transaction. Observations are synchronous with view updates,
so defer follow-up edits until the callback returns.

Tracked offsets follow actual changes. Touching a boundary invalidates
the handle permanently, including on undo. Diagnostics follow that same
rule across a whole line. A single external splice conservatively drops
markers inside its span even when some inner text matches.

Optional entry points register opaque settings with the private adapter.
No engine object crosses the public API. The archive inspector rejects
optional imports from the ordinary graph. Chromium also builds a separate
synthetic consumer with the packed package and frozen development peers.
