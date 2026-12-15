<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Takazudo/zudo-editor/main/doc/public/img/brand/zudo-editor-lockup-white.svg">
  <img src="https://raw.githubusercontent.com/Takazudo/zudo-editor/main/doc/public/img/brand/zudo-editor-lockup.svg" alt="Zudo Editor" width="340">
</picture>

# Zudo Editor

A typed DOM editor for Markdown or plain text. The ESM package
`@takazudo/zudo-editor` is MIT licensed. The first public release targets 0.1.1.

[Documentation](https://zudo-editor.zudolab.dev/) · [日本語](https://zudo-editor.zudolab.dev/ja/)

## Install

Check that `npm view @takazudo/zudo-editor@0.1.1 version` returns `0.1.1`
after maintainer approval. Until then, use the local archive below.
The registry placeholder `0.0.0-stage` does not contain the editor.

```sh
pnpm add @takazudo/zudo-editor@0.1.1 @codemirror/commands@6.11.2 @codemirror/lang-markdown@6.5.3 @codemirror/language@6.13.1 @codemirror/state@6.7.6 @codemirror/view@6.44.2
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
  read-only, mapping selection and preserving local history. Remount on
  identity changes. Use `focus()`, `hasFocus()` and idempotent `destroy()`.
  The host owns persistence, focus policy, styling and removal of its parent.

See [development and compatibility](https://github.com/Takazudo/zudo-editor/blob/main/docs/development.md) and
[extension decisions](https://github.com/Takazudo/zudo-editor/blob/main/docs/architecture.md) in the repository.
