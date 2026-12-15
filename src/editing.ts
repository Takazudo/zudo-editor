import {
  closeCompletion,
  completionStatus,
  currentCompletions,
  pickedCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
} from "@codemirror/autocomplete";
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
import { EditorState, Transaction } from "@codemirror/state";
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
    completion: {
      enabled: autocompletion(),
      // Keep completion state mounted for scheduled work, with no sources
      // or activation bindings while editing is disabled.
      disabled: autocompletion({ override: [], defaultKeymap: false }),
      close(view) {
        const pending = completionStatus(view.state) === "pending";
        closeCompletion(view);
        // Closing hides the menu and cancels debounce. An explicit selection
        // reset also aborts running source contexts before state is replaced.
        if (pending)
          view.dispatch({ selection: view.state.selection, annotations: Transaction.addToHistory.of(false) });
      },
    },
    extensions: [
      search(),
      highlightSelectionMatches(),
      bracketMatching(),
      closeBrackets(),
      indentOnInput(),
      EditorState.transactionFilter.of((tr) => {
        if (!tr.docChanged) return tr;
        const picked = tr.annotation(pickedCompletion);
        if (!picked && !tr.isUserEvent("input.complete")) return tr;
        if (tr.startState.readOnly) return [];
        // Picked options must still belong to the current menu. Some language
        // commands (e.g. tag closing) mark edits without picking an option.
        return picked && !currentCompletions(tr.startState).includes(picked) ? [] : tr;
      }),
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
