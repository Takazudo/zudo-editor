# Changelog

## Unreleased

## 0.1.5

- Add `@takazudo/zudo-editor/code` with `createCodeEditor` for TSX and CSS. The entry re-exports the `Extension` type and keeps `EditorView` private. `@codemirror/lang-javascript`, `@codemirror/lang-css` and `@lezer/highlight` are dependencies so they share the existing `@codemirror/view` peer.

## 0.1.4

- Add `applyExternalChanges` for atomic edits against one document session and LF base, preserving local undo and untouched ranges.

## 0.1.3

- Close autocomplete and cancel pending queries on read-only activation, document switches and teardown.
- Expose semantic fenced token classes and cancel pending fallback reads when editing becomes read-only.
- Preserve editor DOM across document switches and support position restoration, Vim status, selection colors, diagnostic levels, heading levels, fenced highlighting, drop feedback and configurable hanging indent.

- Add isolated document switches, observations, tracked ranges, Markdown context, diagnostics and input callbacks.
- Add optional editing and Vim entries while keeping the five required peers.

## 0.1.2

- Target the first public stable release with the typed editor, DOM-free
  document helper and the same five CodeMirror peers.
- Publish verified Linux builds with provenance and set latest in the same
  operation. Keep the earlier staged candidates unpromoted.

## 0.1.1 — Staged, not promoted

- Prepare the first public npm version with the typed ESM editor, DOM-free
  document helper and five external CodeMirror peers from the bootstrap candidate.
- Add bilingual guides and API documentation, including archive installation
  and the exact registry version to use after maintainer approval.

## 0.1.0 — Bootstrap candidate

- Introduce the MIT-licensed ESM editor and DOM-free document helper.
- Ship typed public entry points and keep five CodeMirror packages external.
- Verify the same archive in independent Markdown and Preact consumers.
- Preserve editing, formatting, selection and history behavior from the private rehearsal.
