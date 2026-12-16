<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Takazudo/zudo-editor/main/doc/public/img/brand/zudo-editor-lockup-white.svg">
  <img src="https://raw.githubusercontent.com/Takazudo/zudo-editor/main/doc/public/img/brand/zudo-editor-lockup.svg" alt="Zudo Editor" width="340">
</picture>

# Zudo Editor

A typed DOM editor for Markdown or plain text. The ESM package
`@takazudo/zudo-editor` is MIT licensed.

[Documentation](https://zudo-editor.zudolab.dev/) · [日本語](https://zudo-editor.zudolab.dev/ja/)

## Install

Check that `npm view @takazudo/zudo-editor@0.1.4 version` returns `0.1.4`
after publication. Until then, use the local archive below.
The registry placeholder `0.0.0-stage` does not contain the editor.

```sh
pnpm add @takazudo/zudo-editor@0.1.4 @codemirror/commands@6.11.2 @codemirror/lang-markdown@6.5.3 @codemirror/language@6.13.1 @codemirror/state@6.7.6 @codemirror/view@6.44.2
```

## Try a local archive

Run `pnpm pack:candidate` in this project and copy the printed tarball to
your host as `editor.tgz`. In a browser project with a bundler, run

```sh
pnpm add ./editor.tgz @codemirror/commands@6.11.2 @codemirror/lang-markdown@6.5.3 @codemirror/language@6.13.1 @codemirror/state@6.7.6 @codemirror/view@6.44.2
```

Load this module after the document body exists.

```js
import { createEditor } from "@takazudo/zudo-editor";

const parent = document.body.appendChild(document.createElement("div"));
const editor = createEditor({
  parent,
  text: "# Draft",
  contentAttributes: { "aria-label": "Article body" },
  onChange: text => console.log(text),
});
editor.setSelection({ anchor: 7, head: 7 });
editor.insert("\n");
editor.focus();
// Call editor.destroy() when the host unmounts.
```

## Contract

- The root exports `createEditor`, `markdownTokenClasses` and the types
  Editor, EditorOptions, EditorConfig, Selection, FormatOptions, MarkdownKeys
  and ContentAttributes. The separate `@takazudo/zudo-editor/document` entry
  exports `computeMinimalContentChange(oldText, newText)` and MinimalContentChange.
  `@takazudo/zudo-editor/code` exports `createCodeEditor` for TSX and CSS.
  It re-exports the `Extension` type and does not return `EditorView`.
  Pass LF-normalized strings to obtain a surrogate-safe { from, to, insert }
  or null. This entry works without a DOM or peers. Package metadata is
  available through `@takazudo/zudo-editor/package.json`.
- Text defaults to empty. Markdown and wrapping default on. Read-only mode,
  dark mode, line numbers and semantic classes default off. Use
  `configure({ readOnly, dark, lineNumbers, wrap, contentAttributes })` for
  partial updates. Supplying contentAttributes replaces the whole host map.
  Use {} to clear it. Provide a label or labelledby and keep validation
  associations current. Supported keys include aria-label, aria-labelledby,
  aria-multiline, aria-required, aria-invalid, aria-describedby, autocorrect,
  autocomplete, autocapitalize, spellcheck and writingsuggestions.
- Set markdown, markdownKeys and tokenClasses at creation. Default
  `list-indent` continues lists at line end and indents with Tab or Shift+Tab.
  `continue-markup` continues lists and quotes mid-line, handles Backspace
  and lets Tab move focus. Plain text ignores both Markdown options.
  Style the exported heading, strong, emphasis, linkText, url, code, mark
  and quote classes in the host.
- Use `getText()`, `getSelection()` and `setSelection({ anchor, head })`.
  Keep direction and count UTF-16 units after LF normalization. Avoid
  splitting surrogate pairs. `insert(text)` replaces the current selection.
  `replace(from, to, text, { selection, scrollIntoView: true })` isolates a
  formatting edit and records its resulting range for redo. Omit the fourth
  argument for an ordinary edit. Formatting rejects invalid boundaries.
- `undo()` and `redo()` report success. Local document changes notify onChange.
  `applyExternal(text)` synchronizes the same document silently, even when
  read-only, mapping selection and preserving local history. Use switchDocument on
  identity changes. Use `focus()`, `hasFocus()` and idempotent `destroy()`.
  The host owns persistence, focus policy, styling and removal of its parent.

See [development and compatibility](https://github.com/Takazudo/zudo-editor/blob/main/docs/development.md) and
[extension decisions](https://github.com/Takazudo/zudo-editor/blob/main/docs/architecture.md) in the repository.

## Atomic external edits

Use `applyExternal(text)` for snapshots. It infers one splice, so two distant edits can invalidate a pending upload between them. When the host knows the individual edits, capture the session and LF text together before computing an `ExternalBatch`.

```ts
const batch = {
  signal: editor.signal,
  base: editor.getText(), // "A\nbo!dy\nZ"
  changes: [
    { from: 0, to: 0, insert: "X\n" },
    { from: 9, to: 9, insert: "\nY" },
  ],
};
const result = editor.applyExternalChanges(batch);
```

Use half-open UTF-16 ranges in the same base. Supply sorted, non-overlapping ranges. At a shared start, insertions run in array order before a replacement. Invalid boundaries, split surrogate pairs, malformed insert text and carriage returns throw `RangeError` before any edit.

`applied` means one silent transaction, even in read-only mode. It maps selection and untouched handles and stays out of local undo. Touching a handle boundary invalidates it. An empty list or only empty insertions returns `unchanged`. On `stale` discard the batch and reconcile the session and text. On `composing` retry the original batch after composition settles or discard it. The editor queues nothing.

## Document sessions

Pass an opaque `documentId` at creation. Call `switchDocument(id, text)`
synchronously. The same ID (`Object.is`) applies a silent external update.
A different ID starts fresh history and selection even for identical text,
preserves editor settings, and aborts the old `editor.signal`. Capture that
signal before async work and discard aborted results. The host still owns
same-document conflicts, validation, persistence and UI.

- `onSelection({anchor, head})` observes the main selection and
  `onFocusChange(focused)` observes focus. Configure CSS strings
  `fontFamily`, `fontSize` and `lineHeight` without resetting history.
- `trackRange({from,to}, className?)` uses zero-based LF UTF-16 offsets.
  Call `get()` on the returned handle for mapped offsets. It returns null
  permanently after edits touching either endpoint or the interior,
  disposal via `dispose()`, a document switch or destruction. Nonempty
  ranges can carry a host CSS class. `linkAt(offset?)` inspects Markdown
  syntax at the cursor or offset. Check kind before using raw destinations.
- Enable `diagnostics: true`, then `setDiagnostics([{line:2,message:"Review"}])`.
  Replace the list with [] to clear. `reveal(line,column)` scrolls to a
  one-based line and UTF-16 column (default 1, bounded to the line).
- Return true from `onPaste(event)`, `onDrop(event,offset)` or
  `onContextMenu(event,offset)` to take over. Return false for normal
  handling. A pointer outside the document can yield null. Keyboard menus
  use the main cursor. Read files and clipboard data during the event.
- Configure `commands: [{key:"Mod-k",priority:10,run:openDialog}]`.
  Higher numbers run first, ties use array order. Return true to consume.
  Composition skips commands. Read-only needs explicit `allowReadOnly`.

## Optional imports

For `/editing` install peers @codemirror/autocomplete@6.20.4,
@codemirror/search@6.7.3 and @codemirror/language-data@6.5.2.
For `/vim` install @replit/codemirror-vim@6.4.0 and @codemirror/search@6.7.3.
These are additional to the five required peers. Import only what you use.

```js
import { createEditor } from "@takazudo/zudo-editor";
import { editingTools } from "@takazudo/zudo-editor/editing";
import { vimMode } from "@takazudo/zudo-editor/vim";

const editor = createEditor({
  parent: document.body.appendChild(document.createElement("div")),
  tools: editingTools(),
  vim: vimMode(() => console.log(editor.getText())),
});
editor.find();
```

Editing tools enable search, folding, fenced languages, bracket pairing,
indentation, completion, multiple and rectangular selections, active line
and match highlighting. Without tools, find returns false. Vim handles keys
before editor defaults. Each pane supplies its own :w callback. Read-only
suspends Vim. Use `configure({vim:null})` to disable it.

### Restore a draft

```js
editor.configure({
  diagnostics: true,
  hangingIndent: false,
  selectionForeground: "#582000",
  vim: vimMode(saveDraft, mode => renderMode(mode)),
});
editor.switchDocument("note-2", "# Title\nBody", {
  selection: { anchor: 8, head: 12 },
  scrollTop: 0,
});
editor.setDiagnostics([{ line: 2, severity: "info", message: "Check wording" }]);
```

Supply your own saveDraft and renderMode. The status callback runs during
initialization and transitions. It receives normal, insert, replace, visual,
visual-line or visual-block, and null on detach. Observe it without editing
inside the callback. The editor keeps its root, scroll and editable elements
while swapping document state. Reuse listeners on those elements. An omitted
position starts a new document at zero. Supply LF UTF-16 character boundaries
and a nonnegative vertical scroll offset in CSS pixels.

With tokenClasses, style the exported heading1 through heading6 classes
on heading lines alongside the generic heading spans. Editing tools retain
embedded language colors. selectionForeground colors all selected text.
Set it to an empty string to restore defaults. Disabling hangingIndent
keeps list keyboard behavior. Writable editors show a drag insertion caret.

The diagnostics lane stays reserved while enabled. On a shared line, error
precedes warning, info and hint. Omitted severity ranks as warning. The
highest level sets data-severity on the marker. The tooltip and accessible
status retain all messages. The host chooses colors, localized messages,
status UI, document IDs, saved positions and file acceptance.

### Style fenced code

Import `fencedTokenClasses` from `@takazudo/zudo-editor/editing`. With
`tools: editingTools()` and `tokenClasses: true`, supported language parsers
add the following classes alongside their default highlighting. Apply
`sample` and the theme to your own editor parent. Choose colors for the
actual background. This example uses white and #202124.

```css
.sample { --comment: #33554d; --keyword: #763000; --type: #273f80; --string: #862340; --number: #265417; --other: #263042; }
.sample.dark { --comment: #addace; --keyword: #ffd199; --type: #b9ccff; --string: #ffc3cc; --number: #bbf593; --other: #dde6fa; }
.sample .zudo-code-comment { color: var(--comment); }
.sample .zudo-code-keyword { color: var(--keyword); }
.sample .zudo-code-type { color: var(--type); }
.sample .zudo-code-string { color: var(--string); }
.sample .zudo-code-number { color: var(--number); }
.sample .zudo-code-other { color: var(--other); }
```

The keys are comment, keyword, type, string, number and other. Use other
for remaining highlighted tokens such as variable definitions. Available
roles depend on the language. Selection foreground takes precedence.
Entering read-only mode cancels pending fallback clipboard and file reads,
even if editing resumes immediately. Host-handled transfers remain the
host's responsibility.

### TSX and CSS

Import `createCodeEditor` from `@takazudo/zudo-editor/code`. This entry does
not parse Markdown and does not change `createEditor`. `language` is `tsx`
or `css`. `editable` defaults to false. `lineNumbers` and `wrap` default to
true. Pass `label` to set `aria-label` on `.cm-content`; omit it, and the
attribute is absent. An empty string still sets the attribute. Read-only
content does not receive an extra tabindex. `replace(from, to, insert)`
edits an editable document and calls `onChange` with the full text. It does
nothing when the view is read-only or after `destroy()`. `destroy()` is safe
to repeat.

The default `sgCodeTheme` uses `var(--sg-code-*)`. Pass `theme` to replace
that map. `extensions` are appended after the low-precedence theme, so a
host rule of equal specificity wins. Active line and gutter highlighting
run only while `editable` is true. The entry does not add folding, search
or autocomplete.

`@codemirror/lang-javascript@^6.2.5`, `@codemirror/lang-css@^6.3.1` and
`@lezer/highlight@^1.2.5` are dependencies of this package. Keep the five
required peers, including `@codemirror/view@^6.43.8`. Do not add a second
view range. Load the module from the browser. Evaluating it does not read
the DOM.

```js
import { createCodeEditor } from "@takazudo/zudo-editor/code";

const parent = document.body.appendChild(document.createElement("div"));
const source = createCodeEditor({
  parent,
  text: 'const title: string = "Hello";',
  language: "tsx",
  label: "Source",
});
source.destroy();
```

Editing tools close autocomplete synchronously when switching documents,
entering read-only mode or destroying the editor. Pending suggestions are
discarded. After unlocking, type or press Ctrl-Space for new suggestions.
Read-only mode still allows navigation, selection and silent external updates.
