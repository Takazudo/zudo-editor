import { autocompletion, closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { languages } from "@codemirror/language-data";
import { search, searchKeymap, highlightSelectionMatches, openSearchPanel } from "@codemirror/search";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  defaultHighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import {
  keymap,
  drawSelection,
  rectangularSelection,
  crosshairCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
} from "@codemirror/view";
import { register } from "./internal/index.js";
import type { EditingTools } from "./index.js";

export function editingTools(): EditingTools {
  return register({} as EditingTools, {
    languages,
    // A custom Markdown highlighter disables the engine's general fallback.
    // Restore it only inside embedded language trees.
    fencedHighlight: syntaxHighlighting({
      scope: (node) => node.name !== "Document",
      style: (tags) => defaultHighlightStyle.style(tags),
    }),
    find: openSearchPanel,
    extensions: [
      search(),
      highlightSelectionMatches(),
      bracketMatching(),
      closeBrackets(),
      indentOnInput(),
      autocompletion(),
      foldGutter(),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      EditorState.allowMultipleSelections.of(true),
      drawSelection(),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      keymap.of([...closeBracketsKeymap, ...searchKeymap, ...foldKeymap]),
    ],
  });
}
