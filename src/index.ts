import { Compartment, EditorState, Prec, Transaction, type StateCommand } from "@codemirror/state";
import { EditorView, dropCursor, keymap, runScopeHandlers, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, isolateHistory, redo, undo } from "@codemirror/commands";
import { deleteMarkupBackward, insertNewlineContinueMarkup, markdown } from "@codemirror/lang-markdown";
import { syntaxHighlighting } from "@codemirror/language";
import {
  context,
  resolve,
  tracking,
  applySameDocument,
  listHangingIndent,
  markdownListIndent,
  sessionState,
  dropFiles,
  textTransfers,
  headingLevels,
  selectedText,
} from "./internal/index.js";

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

declare const capability: unique symbol;
export interface EditingTools {
  readonly [capability]: "editing";
}
export interface VimMode {
  readonly [capability]: "vim";
}
export interface TextRange {
  from: number;
  to: number;
}
export interface ExternalBatch {
  /** Capture editor.signal and getText() together before computing changes. */
  signal: AbortSignal;
  base: string;
  changes: readonly (TextRange & { insert: string })[];
}
export type ExternalResult = "applied" | "unchanged" | "stale" | "composing";
export interface LinkContext extends TextRange {
  kind: "link" | "image" | "reference" | "code";
  destination?: string;
  reference?: string;
}
export interface Command {
  key: string;
  priority?: number;
  allowReadOnly?: boolean;
  run: () => boolean;
}
export type DiagnosticSeverity = "error" | "warning" | "info" | "hint";
export interface DocumentPosition {
  selection?: Selection;
  scrollTop?: number;
}
export interface EditorConfig {
  hangingIndent?: boolean;
  selectionForeground?: string;
  commands?: readonly Command[];
  diagnostics?: boolean;
  fontFamily?: string;
  fontSize?: string;
  lineHeight?: string;
  vim?: VimMode | null;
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
  heading1: "zudo-md-heading1",
  heading2: "zudo-md-heading2",
  heading3: "zudo-md-heading3",
  heading4: "zudo-md-heading4",
  heading5: "zudo-md-heading5",
  heading6: "zudo-md-heading6",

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
  documentId?: unknown;
  tools?: EditingTools;
  onSelection?: (selection: Selection) => void;
  onFocusChange?: (focused: boolean) => void;
  onPaste?: (event: ClipboardEvent) => boolean;
  onDrop?: (event: DragEvent, offset: number | null) => boolean;
  onContextMenu?: (event: MouseEvent | KeyboardEvent, offset: number | null) => boolean;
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

function markdownExtensions(keys: MarkdownKeys, tokenClasses: boolean, tools: ReturnType<typeof resolve>) {
  if (keys !== "list-indent" && keys !== "continue-markup") {
    throw new RangeError(`Unknown markdownKeys preset: ${String(keys)}`);
  }
  // CodeMirror's Markdown commands do not check EditorState.readOnly.
  const writable =
    (command: StateCommand): StateCommand =>
    (target) =>
      !target.state.readOnly && command(target);
  return [
    markdown({ addKeymap: false, codeLanguages: tools.languages }),
    keys === "continue-markup"
      ? Prec.high(
          keymap.of([
            { key: "Enter", run: writable(insertNewlineContinueMarkup) },
            { key: "Backspace", run: writable(deleteMarkupBackward) },
          ]),
        )
      : markdownListIndent(),
    tokenClasses ? (tools.fencedHighlight ?? []) : [],
    tokenClasses
      ? headingLevels([
          markdownTokenClasses.heading1,
          markdownTokenClasses.heading2,
          markdownTokenClasses.heading3,
          markdownTokenClasses.heading4,
          markdownTokenClasses.heading5,
          markdownTokenClasses.heading6,
        ])
      : [],
    tokenClasses ? syntaxHighlighting(tokenHighlighter) : [],
  ];
}

const darkTheme = EditorView.theme({ "&": { color: "#eee", backgroundColor: "#202124" } }, { dark: true });

function settings(
  {
    commands = [],
    selectionForeground,
    hangingIndent = true,
    vim,
    diagnostics,
    fontFamily,
    fontSize,
    lineHeight,
    contentAttributes,
    readOnly = false,
    dark = false,
    lineNumbers: gutter,
    wrap = true,
  }: EditorConfig,
  tracker: ReturnType<typeof tracking>,
  markdown: boolean,
  completion: ReturnType<typeof resolve>["completion"],
) {
  const bindings = [...commands].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const style = document.createElement("span").style;
  Object.assign(style, { fontFamily, fontSize, lineHeight });
  if (selectionForeground) style.setProperty("--zudo-selection-fg", selectionForeground);
  return [
    Prec.highest(
      keymap.of(
        bindings.map((command) => ({
          key: command.key,
          scope: "host",
          run: (view) =>
            !view.composing && (!view.state.readOnly || !!command.allowReadOnly) && command.run(),
        })),
      ),
    ),
    readOnly ? [] : resolve(vim ?? undefined).extensions,
    completion ? (readOnly ? completion.disabled : completion.enabled) : [],
    diagnostics ? tracker.diagnostics : [],
    markdown && hangingIndent ? listHangingIndent() : [],
    selectionForeground ? selectedText() : [],
    !readOnly ? dropCursor() : [],
    EditorState.readOnly.of(readOnly),
    EditorView.editable.of(!readOnly),
    EditorView.contentAttributes.of({
      ...editableAttributes(contentAttributes),
      ...(style.cssText ? { style: style.cssText } : {}),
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
  documentId,
  tools,
  onSelection,
  onFocusChange,
  onPaste,
  onDrop,
  onContextMenu,
  ...initial
}: EditorOptions) {
  const extras = resolve(tools);
  const language = useMarkdown ? markdownExtensions(markdownKeys, tokenClasses, extras) : [];
  const scope = new Compartment();
  let config = initial;
  let syncing = false;
  let destroyed = false;
  let generation = new AbortController();
  let tracker = tracking();
  function stateFor(body: string, selection?: Selection) {
    const lifetime = generation;
    const transfers = textTransfers(onPaste);
    const handlers = EditorView.domEventHandlers({
      paste(event, v) {
        const { signal } = transfers;
        return !v.state.readOnly && !v.compositionStarted && (!!onPaste?.(event) || signal.aborted);
      },
      drop(event, v) {
        const { signal } = transfers;
        if (v.state.readOnly) return true;
        if (!v.compositionStarted && onDrop?.(event, v.posAtCoords({ x: event.clientX, y: event.clientY })))
          return true;
        return signal.aborted || dropFiles(v, event, signal);
      },
      contextmenu: (event, v) =>
        !!onContextMenu?.(
          event,
          event.clientX || event.clientY
            ? v.posAtCoords({ x: event.clientX, y: event.clientY })
            : v.state.selection.main.head,
        ),
      keydown(event, v) {
        if (event.isComposing || event.keyCode === 229 || v.compositionStarted) return false;
        if (runScopeHandlers(v, event, "host")) return true;
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
          return !!onContextMenu?.(event, v.state.selection.main.head);
        return false;
      },
    });
    return sessionState(
      body,
      [
        Prec.highest(handlers),
        transfers.plugin,
        tracker.plugin,
        scope.of(settings(config, tracker, useMarkdown, extras.completion)),
        history(),
        language,
        extras.extensions,
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.updateListener.of((update) => {
          if (lifetime.signal.aborted) return;
          const { anchor, head } = update.state.selection.main;
          if (!update.startState.selection.eq(update.state.selection)) onSelection?.({ anchor, head });
          if (!lifetime.signal.aborted && update.focusChanged) onFocusChange?.(update.view.hasFocus);
        }),
      ],
      (value) => {
        if (!syncing && !lifetime.signal.aborted) onChange?.(value);
      },
      selection,
    );
  }
  const view = new EditorView({ parent, state: stateFor(text) });
  function track({ from, to }: TextRange, className?: string, message?: string) {
    checkBoundary(view.state.doc, from);
    checkBoundary(view.state.doc, to);
    if (from > to) throw new RangeError("Reversed range");
    const { marks } = tracker;
    const id = {};
    if (!destroyed) {
      marks.set(id, { from, to, className, message });
      tracker.refresh(view);
    }
    return {
      get(): TextRange | null {
        const r = marks.get(id);
        return r ? { from: r.from, to: r.to } : null;
      },
      dispose() {
        if (marks.delete(id)) tracker.refresh(view);
      },
    };
  }
  function silentUpdate(update: () => void) {
    syncing = true;
    try {
      update();
    } finally {
      syncing = false;
    }
  }
  function applyExternal(value: string) {
    if (!destroyed) silentUpdate(() => applySameDocument(view, value, [Transaction.addToHistory.of(false)]));
  }
  function applyExternalChanges({ signal, base, changes }: ExternalBatch): ExternalResult {
    if (destroyed || signal !== generation.signal || base !== view.state.doc.toString()) return "stale";
    if (view.compositionStarted) return "composing";

    const { doc } = view.state;
    let end = 0;
    const edits: Array<TextRange & { insert: string }> = [];
    for (const { from, to, insert } of changes) {
      checkBoundary(doc, from);
      checkBoundary(doc, to);
      if (from < end || from > to) throw new RangeError("Expected ordered, non-overlapping changes");
      if (typeof insert !== "string" || insert.includes("\r") || !insert.isWellFormed())
        throw new RangeError("Expected well-formed LF text");
      end = to;
      if (from !== to || insert.length) edits.push({ from, to, insert });
    }
    if (!edits.length) return "unchanged";
    silentUpdate(() => view.dispatch({ changes: edits, annotations: Transaction.addToHistory.of(false) }));
    return "applied";
  }
  const editable = () => !destroyed && !view.state.readOnly;
  return {
    get signal() {
      return generation.signal;
    },
    switchDocument(id: unknown, body: string, position: DocumentPosition = {}) {
      if (destroyed) return;
      const { selection, scrollTop } = position;
      if (selection) {
        const doc = view.state.toText(body);
        checkBoundary(doc, selection.anchor);
        checkBoundary(doc, selection.head);
      }
      if (scrollTop !== undefined && (!Number.isFinite(scrollTop) || scrollTop < 0))
        throw new RangeError("Invalid scroll offset");
      const same = Object.is(id, documentId);
      if (same) {
        applyExternal(body);
        if (selection) view.dispatch({ selection });
      } else {
        extras.completion?.close(view);
        const previous = generation;
        tracker.marks.clear();
        tracker = tracking();
        generation = new AbortController();
        documentId = id;
        const next = generation;
        view.setState(stateFor(body, selection));
        previous.abort();
        if (destroyed || generation !== next) return;
        view.scrollDOM.scrollTop = 0;
        view.scrollDOM.scrollLeft = 0;
      }
      if (scrollTop !== undefined) {
        // Measure the new document before scrolling so estimated line heights
        // cannot shift the requested pixel position during the first layout.
        if (scrollTop > 0) view.lineBlockAtHeight(scrollTop);
        view.scrollDOM.scrollTop = scrollTop;
      }
      if (!same) onSelection?.(selection ?? { anchor: 0, head: 0 });
    },
    trackRange(range: TextRange, className?: string) {
      return track(range, className);
    },
    setDiagnostics(items: readonly { line: number; message: string; severity?: DiagnosticSeverity }[]) {
      const entries = items.map(({ line, message, severity }) => {
        const { from, to } = view.state.doc.line(line);
        return { from, to, message, severity };
      });
      if (destroyed) return;
      const { marks } = tracker;
      for (const [key, r] of marks) if (r.message !== undefined) marks.delete(key);
      for (const entry of entries) marks.set({}, entry);
      tracker.refresh(view);
    },
    linkAt(offset = view.state.selection.main.head): LinkContext | null {
      checkBoundary(view.state.doc, offset);
      return useMarkdown ? context(view.state, offset) : null;
    },
    reveal(line: number, column = 1) {
      if (destroyed) return;
      const row = view.state.doc.line(line);
      const anchor = Math.min(row.to, row.from + Math.max(0, column - 1));
      checkBoundary(view.state.doc, anchor);
      view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: "center" }) });
    },
    find: () => !destroyed && (extras.find?.(view) ?? false),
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
    applyExternal,
    applyExternalChanges,
    configure(patch: EditorConfig) {
      if (destroyed) return;
      const next = { ...config, ...patch };
      const effects = scope.reconfigure(settings(next, tracker, useMarkdown, extras.completion));
      if (next.readOnly && !view.state.readOnly) extras.completion?.close(view);
      view.dispatch({ effects });
      config = next;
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
      extras.completion?.close(view);
      tracker.marks.clear();
      generation.abort();
      view.destroy();
    },
  };
}

export type Editor = ReturnType<typeof createEditor>;
