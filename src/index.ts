import { Compartment, EditorState, Prec, Transaction, type StateCommand } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, isolateHistory, redo, undo } from "@codemirror/commands";
import { deleteMarkupBackward, insertNewlineContinueMarkup, markdown } from "@codemirror/lang-markdown";
import { syntaxHighlighting } from "@codemirror/language";
import { applySameDocument, listHangingIndent, markdownListIndent, mountView } from "./internal/index.js";

const attributeNames = [
  "aria-label",
  "aria-labelledby",
  "aria-multiline",
  "aria-required",
  "aria-invalid",
  "aria-describedby",
  "autocorrect",
  "autocomplete",
  "autocapitalize",
  "spellcheck",
  "writingsuggestions",
] as const;

export type ContentAttributes = Partial<Record<(typeof attributeNames)[number], string>>;

function editableAttributes(attributes: ContentAttributes = {}) {
  const result: Record<string, string> = {};
  for (const name of attributeNames) {
    const value = attributes[name];
    if (Object.hasOwn(attributes, name) && typeof value === "string") result[name] = value;
  }
  return result;
}

export interface EditorConfig {
  /** Replaces all host attributes. Omit to keep them or pass {} to restore editor defaults. */
  contentAttributes?: ContentAttributes;
  readOnly?: boolean;
  dark?: boolean;
  lineNumbers?: boolean;
  wrap?: boolean;
}

/**
 * Markdown keyboard behavior, fixed at creation.
 * - "list-indent" (default): Enter at the end of a list item continues it and
 *   Tab/Shift-Tab indent list items.
 * - "continue-markup": Enter continues list and quote markup at any position
 *   and Backspace removes it; Tab is left to the browser for focus traversal.
 */
export type MarkdownKeys = "list-indent" | "continue-markup";

/** Stable classes added to Markdown syntax when `tokenClasses` is enabled. */
export const markdownTokenClasses = {
  heading: "zudo-md-heading",
  strong: "zudo-md-strong",
  emphasis: "zudo-md-emphasis",
  linkText: "zudo-md-link",
  url: "zudo-md-url",
  code: "zudo-md-code",
  mark: "zudo-md-mark",
  quote: "zudo-md-quote",
} as const;

export interface EditorOptions extends EditorConfig {
  parent: HTMLElement;
  text?: string;
  markdown?: boolean;
  /** Ignored when markdown is false. */
  markdownKeys?: MarkdownKeys;
  /** Add markdownTokenClasses to Markdown syntax. The host supplies the styles. */
  tokenClasses?: boolean;
  onChange?: (text: string) => void;
}

export interface Selection {
  anchor: number;
  head: number;
}

export interface FormatOptions {
  /** Absolute UTF-16 offsets in the resulting LF-normalized document. */
  selection: Selection;
  scrollIntoView?: boolean;
}

function checkBoundary(doc: EditorState["doc"], offset: number) {
  if (
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > doc.length ||
    (offset > 0 && offset < doc.length && doc.sliceString(offset - 1, offset + 1).codePointAt(0)! > 0xffff)
  ) {
    throw new RangeError("Expected a UTF-16 character boundary");
  }
}

// Keyed by the names of the standard highlighting tags exported by
// @lezer/highlight. A tag's set lists it and then its parents, so the first
// match is the most specific one, as in HighlightStyle.
const tokenClassByTag = new Map<string, string>([
  ["heading", markdownTokenClasses.heading],
  ["strong", markdownTokenClasses.strong],
  ["emphasis", markdownTokenClasses.emphasis],
  ["link", markdownTokenClasses.linkText],
  ["url", markdownTokenClasses.url],
  ["monospace", markdownTokenClasses.code],
  ["processingInstruction", markdownTokenClasses.mark],
  ["quote", markdownTokenClasses.quote],
]);

const tokenHighlighter: Parameters<typeof syntaxHighlighting>[0] = {
  style(tags) {
    const classes = new Set<string>();
    for (const tag of tags) {
      const match = tag.set.find((candidate) => tokenClassByTag.has(String(candidate)));
      if (match) classes.add(tokenClassByTag.get(String(match))!);
    }
    return classes.size ? [...classes].join(" ") : null;
  },
};

function markdownExtensions(keys: MarkdownKeys, tokenClasses: boolean) {
  if (keys !== "list-indent" && keys !== "continue-markup") {
    throw new RangeError(`Unknown markdownKeys preset: ${String(keys)}`);
  }
  // CodeMirror's Markdown commands do not check EditorState.readOnly.
  const writable =
    (command: StateCommand): StateCommand =>
    (target) =>
      !target.state.readOnly && command(target);
  return [
    markdown({ addKeymap: false }),
    keys === "continue-markup"
      ? Prec.high(
          keymap.of([
            { key: "Enter", run: writable(insertNewlineContinueMarkup) },
            { key: "Backspace", run: writable(deleteMarkupBackward) },
          ]),
        )
      : markdownListIndent(),
    listHangingIndent(),
    tokenClasses ? syntaxHighlighting(tokenHighlighter) : [],
  ];
}

const darkTheme = EditorView.theme(
  { "&": { color: "#eee", backgroundColor: "#202124" } },
  { dark: true },
);

function settings({
  contentAttributes,
  readOnly = false,
  dark = false,
  lineNumbers: gutter,
  wrap = true,
}: EditorConfig) {
  return [
    EditorState.readOnly.of(readOnly),
    EditorView.editable.of(!readOnly),
    EditorView.contentAttributes.of({
      ...editableAttributes(contentAttributes),
      ...(readOnly ? { tabindex: "0" } : {}),
    }),
    dark ? darkTheme : [],
    gutter ? lineNumbers() : [],
    wrap ? EditorView.lineWrapping : [],
  ];
}

export function createEditor({
  parent,
  text = "",
  onChange,
  markdown: useMarkdown = true,
  markdownKeys = "list-indent",
  tokenClasses = false,
  ...initial
}: EditorOptions) {
  const language = useMarkdown ? markdownExtensions(markdownKeys, tokenClasses) : [];
  const scope = new Compartment();
  let config = initial;
  let syncing = false;
  let destroyed = false;
  const view = mountView(
    parent,
    text,
    [
      scope.of(settings(config)),
      history(),
      language,
      keymap.of([...defaultKeymap, ...historyKeymap]),
    ],
    (value) => {
      if (!syncing) onChange?.(value);
    },
  );
  const editable = () => !destroyed && !view.state.readOnly;
  return {
    getText: () => view.state.doc.toString(),
    getSelection(): Selection {
      const { anchor, head } = view.state.selection.main;
      return { anchor, head };
    },
    setSelection(selection: Selection) {
      if (!destroyed) view.dispatch({ selection });
    },
    insert(value: string) {
      if (editable()) view.dispatch(view.state.replaceSelection(value));
    },
    /** Supplying format options isolates the command from adjacent undo steps. */
    replace(from: number, to: number, insert: string, format?: FormatOptions) {
      if (!editable()) return;
      if (!format) {
        view.dispatch({ changes: { from, to, insert } });
        return;
      }
      const { state } = view;
      checkBoundary(state.doc, from);
      checkBoundary(state.doc, to);
      const transaction = state.update({
        changes: { from, to, insert },
        selection: format.selection,
        scrollIntoView: format.scrollIntoView,
        annotations: isolateHistory.of("full"),
        userEvent: "input.format",
      });
      checkBoundary(transaction.newDoc, format.selection.anchor);
      checkBoundary(transaction.newDoc, format.selection.head);
      // History otherwise infers the redo selection by mapping the old range
      // across the entire replacement. Record the actual range in the same
      // view update, without adding another document edit.
      const checkpoint = transaction.state.update({ selection: transaction.newSelection });
      view.update([transaction, checkpoint]);
    },
    applyExternal(value: string) {
      if (destroyed) return;
      syncing = true;
      try {
        applySameDocument(view, value, [Transaction.addToHistory.of(false)]);
      } finally {
        syncing = false;
      }
    },
    configure(patch: EditorConfig) {
      if (destroyed) return;
      config = { ...config, ...patch };
      view.dispatch({ effects: scope.reconfigure(settings(config)) });
    },
    undo: () => editable() && undo(view),
    redo: () => editable() && redo(view),
    focus() {
      if (!destroyed) view.focus();
    },
    hasFocus: () => !destroyed && view.hasFocus,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      view.destroy();
    },
  };
}

export type Editor = ReturnType<typeof createEditor>;
