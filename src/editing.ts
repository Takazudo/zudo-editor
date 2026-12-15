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

/** Semantic classes for embedded languages when tokenClasses is enabled. */
export const fencedTokenClasses = {
  comment: "zudo-code-comment",
  keyword: "zudo-code-keyword",
  type: "zudo-code-type",
  string: "zudo-code-string",
  number: "zudo-code-number",
  /** Remaining tokens with a built-in highlight style. */
  other: "zudo-code-other",
} as const;

const roles = new Map<string, string>([
  ["comment", fencedTokenClasses.comment],
  ["keyword", fencedTokenClasses.keyword],
  ["typeName", fencedTokenClasses.type],
  ["string", fencedTokenClasses.string],
  ["number", fencedTokenClasses.number],
]);

export function editingTools(): EditingTools {
  return register({} as EditingTools, {
    languages,
    // A custom Markdown highlighter disables the engine's general fallback.
    // Restore it only inside embedded language trees.
    fencedHighlight: syntaxHighlighting({
      scope: (node) => node.name !== "Document",
      style(tags) {
        const classes = new Set<string>();
        const fallback = defaultHighlightStyle.style(tags);
        for (const tag of tags) {
          // The tag set includes more general parents such as number for integer.
          for (const parent of tag.set) {
            const role = roles.get(String(parent));
            if (role) {
              classes.add(role);
              break;
            }
          }
        }
        if (fallback) {
          if (!classes.size) classes.add(fencedTokenClasses.other);
          classes.add(fallback);
        }
        return classes.size ? [...classes].join(" ") : null;
      },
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
