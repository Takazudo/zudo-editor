import { Decoration, GutterMarker, ViewPlugin, gutter, type ViewUpdate } from "@codemirror/view";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { markdown } from "@codemirror/lang-markdown";
import type { DiagnosticSeverity, LinkContext, TextRange } from "../index.js";

import { EditorState, type Annotation, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { computeMinimalContentChange } from "./document.js";

export * from "./list-hanging-indent.js";
export * from "./markdown-list-indent.js";

/** Hosts supply the entire ordered extension stack, including their own history policy. */
export function mountView(
  parent: HTMLElement,
  text: string,
  extensions: Extension,
  onChange?: (text: string) => void,
) {
  return new EditorView({ state: sessionState(text, extensions, onChange), parent });
}
export function sessionState(
  text: string,
  extensions: Extension,
  onChange?: (text: string) => void,
  selection?: { anchor: number; head: number },
) {
  const listener = EditorView.updateListener.of((update) => {
    if (update.docChanged) onChange?.(update.state.doc.toString());
  });
  return EditorState.create({ doc: text, extensions: [extensions, listener], selection });
}

export function applySameDocument(
  view: EditorView,
  text: string,
  annotations: readonly Annotation<unknown>[],
  current = view.state.doc.toString(),
) {
  const changes = computeMinimalContentChange(current, view.state.toText(text).toString());
  if (changes) view.dispatch({ changes, annotations });
}

type Tools = {
  completion?: { enabled: Extension; disabled: Extension; close: (view: EditorView) => void };
  fencedHighlight?: Extension;
  extensions: Extension;
  languages?: NonNullable<Parameters<typeof markdown>[0]>["codeLanguages"];
  find?: (view: EditorView) => boolean;
};
const registry = new WeakMap<object, Tools>();
export function register<T extends object>(token: T, tools: Tools) {
  registry.set(token, tools);
  return token;
}
export function resolve(token?: object): Tools {
  if (!token) return { extensions: [] };
  const tools = registry.get(token);
  if (!tools) throw new TypeError("Unknown editor option");
  return tools;
}

export function context(state: EditorState, pos: number): LinkContext | null {
  const tree = ensureSyntaxTree(state, pos, 50);
  if (!tree) return null;
  for (const bias of [1, -1] as const) {
    for (let n: ReturnType<typeof tree.resolve> | null = tree.resolve(pos, bias); n; n = n.parent) {
      const { name, from, to } = n;
      if (["InlineCode", "CodeBlock", "FencedCode"].includes(name)) return { kind: "code", from, to };
      if (name === "Link" || name === "Image" || name === "Autolink") {
        const url = n.getChild("URL");
        const label = n.getChild("LinkLabel");
        return {
          kind: name === "Image" ? "image" : url ? "link" : "reference",
          from,
          to,
          destination: url ? state.sliceDoc(url.from, url.to) : undefined,
          reference: label ? state.sliceDoc(label.from, label.to) : undefined,
        };
      }
    }
  }
  return null;
}

export function headingLevels(classes: readonly string[]) {
  function build(view: EditorView) {
    const state = view.state;
    const ranges = [];
    const tree = syntaxTree(state);
    const marks = new Map<number, string>();
    for (const { from, to } of view.visibleRanges)
      tree.iterate({
        from,
        to,
        enter(node) {
          const match = /^(?:ATX|Setext)Heading([1-6])$/.exec(node.name);
          if (match) {
            const cls = classes[Number(match[1]) - 1]!;
            for (
              let line = state.doc.lineAt(node.from).number;
              line <= state.doc.lineAt(node.to).number;
              line++
            )
              marks.set(state.doc.line(line).from, cls);
          }
        },
      });
    for (const [pos, cls] of marks) ranges.push(Decoration.line({ class: cls }).range(pos));
    return Decoration.set(ranges, true);
  }
  return ViewPlugin.define(
    (view) => ({
      decorations: build(view),
      update(update: ViewUpdate) {
        if (update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state))
          this.decorations = build(view);
      },
    }),
    { decorations: (v) => v.decorations },
  );
}

const selectionTheme = EditorView.baseTheme({
  ".zudo-selection, .zudo-selection *": {
    color: "var(--zudo-selection-fg) !important",
    "-webkit-text-fill-color": "var(--zudo-selection-fg) !important",
  },
});
export function selectedText() {
  const mark = Decoration.mark({ class: "zudo-selection" });
  return [
    selectionTheme,
    EditorView.decorations.compute(["selection"], (state) =>
      Decoration.set(state.selection.ranges.flatMap((r) => (r.empty ? [] : [mark.range(r.from, r.to)]))),
    ),
  ];
}

type Notice = { message: string; severity?: DiagnosticSeverity };
export type Mark = TextRange & Partial<Notice> & { className?: string };
const levels = ["error", "warning", "info", "hint"] as const;
const label = (item: Notice) => (item.severity ? item.severity + ": " + item.message : item.message);
class DiagnosticMarker extends GutterMarker {
  constructor(readonly items: Notice[]) {
    super();
  }
  toDOM(view: EditorView) {
    const el = view.dom.ownerDocument.createElement("span");
    el.style.cssText = "display:inline-block;width:1.5em;text-align:center";
    const level = this.items[0]?.severity ?? "warning";
    el.textContent = { error: "✖", warning: "⚠", info: "ⓘ", hint: "◇" }[level];
    if (this.items.length) {
      el.dataset.severity = level;
      el.title = this.items.map(label).join("\n");
      el.setAttribute("aria-label", el.title);
    }
    return el;
  }
}
export function tracking() {
  const marks = new Map<object, Mark>();
  const messages = new Map<number, Notice[]>();
  let revision = 0;
  let dirty = false;
  const refresh = (view: EditorView) => {
    dirty = true;
    view.dispatch({});
  };
  const plugin = ViewPlugin.fromClass(
    class {
      decorations = Decoration.none;
      update(update: ViewUpdate) {
        if (!dirty && (!update.docChanged || !marks.size)) return;
        revision++;
        dirty = false;
        messages.clear();
        for (const [id, r] of marks) {
          let touched = false;
          update.changes.iterChangedRanges((a, b) => {
            if (a <= r.to && b >= r.from) touched = true;
          }, true);
          if (touched) marks.delete(id);
          else {
            r.from = update.changes.mapPos(r.from);
            r.to = update.changes.mapPos(r.to);
            if (r.message) {
              const line = update.state.doc.lineAt(r.from).from;
              const list = messages.get(line) ?? [];
              list.push({ message: r.message, severity: r.severity });
              messages.set(line, list);
            }
          }
        }
        for (const list of messages.values())
          list.sort(
            (a, b) => levels.indexOf(a.severity ?? "warning") - levels.indexOf(b.severity ?? "warning"),
          );
        this.decorations = Decoration.set(
          Array.from(marks.values()).flatMap((r) =>
            r.className && r.from < r.to ? [Decoration.mark({ class: r.className }).range(r.from, r.to)] : [],
          ),
          true,
        );
      }
    },
    { decorations: (v) => v.decorations },
  );
  // The engine hides its visual gutters from assistive technology.
  const accessible = ViewPlugin.define((view) => {
    const status = view.dom.ownerDocument.createElement("div");
    status.setAttribute("role", "status");
    status.style.cssText = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)";
    view.dom.append(status);
    let rendered = -1;
    function render() {
      if (rendered === revision) return;
      rendered = revision;
      const text = Array.from(
        messages,
        ([pos, list]) => view.state.doc.lineAt(pos).number + " · " + list.map(label).join(", "),
      ).join("\n");
      if (text !== status.textContent) status.textContent = text;
    }
    render();
    return {
      update: render,
      destroy() {
        status.remove();
      },
    };
  });
  const diagnostics = [
    accessible,
    gutter({
      initialSpacer: () => new DiagnosticMarker([]),
      class: "zudo-diagnostics",
      lineMarkerChange: () => true,
      lineMarker(view, line) {
        const list = messages.get(line.from);
        return list ? new DiagnosticMarker(list) : null;
      },
    }),
  ];
  return { marks, plugin, diagnostics, refresh };
}

// A native file read can outlive the current document even though the
// editor DOM stays mounted. Own the asynchronous part of the fallback.
export function dropFiles(view: EditorView, event: DragEvent, signal: AbortSignal) {
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (!files.length) return false;
  const { doc } = view.state;
  const from = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
  const reads = files.map(async (file) => {
    try {
      const text = await file.text();
      return /[\x00-\x08\x0e-\x1f]{2}/.test(text) ? null : text;
    } catch {
      return null;
    }
  });
  void Promise.all(reads).then((parts) => {
    if (signal.aborted || view.state.readOnly || view.state.doc !== doc) return;
    const insert = view.state.toText(parts.filter((part) => part !== null).join("\n"));
    if (!insert.length) return;
    view.focus();
    if (signal.aborted || view.state.readOnly || view.state.doc !== doc) return;
    view.dispatch({
      changes: { from, insert },
      selection: { anchor: from, head: from + insert.length },
      userEvent: "input.drop",
    });
  });
  return true;
}

// Browsers without clipboardData paste into a temporary native control.
// Keep its focus and pending read scoped to this plugin's lifetime.
export function textTransfers(onPaste?: (event: ClipboardEvent) => boolean) {
  // Snapshot before calling a host handler. A transient read-only interval
  // invalidates the transfer even if the same document is editable again.
  let permission = new AbortController();
  const plugin = ViewPlugin.define((view) => {
    let cancel = () => {};
    function capture(event: ClipboardEvent) {
      if (event.clipboardData || event.defaultPrevented || !view.contentDOM.contains(event.target as Node))
        return;
      event.stopImmediatePropagation();
      const { signal } = permission;
      if (view.state.readOnly || (!view.compositionStarted && onPaste?.(event)) || signal.aborted) {
        event.preventDefault();
        return;
      }
      cancel();
      const { doc } = view.state;
      const target = view.dom.ownerDocument.createElement("textarea");
      target.style.cssText = "position:fixed;left:-10000px;top:0";
      view.dom.append(target);
      const timer = setTimeout(() => {
        const value = target.value;
        const focused = target.ownerDocument.activeElement === target;
        cancel();
        if (focused) view.focus();
        if (!signal.aborted && value && view.state.doc === doc && !view.state.readOnly) {
          view.dispatch(view.state.replaceSelection(value), {
            userEvent: "input.paste",
            scrollIntoView: true,
          });
        }
      }, 50);
      cancel = () => {
        clearTimeout(timer);
        target.remove();
        cancel = () => {};
      };
      target.focus();
    }
    view.dom.addEventListener("paste", capture, true);
    return {
      update({ startState, state }: ViewUpdate) {
        if (!startState.readOnly && state.readOnly) {
          permission.abort();
          cancel();
          permission = new AbortController();
        }
      },
      destroy() {
        permission.abort();
        view.dom.removeEventListener("paste", capture, true);
        cancel();
      },
    };
  });
  return {
    plugin,
    get signal() {
      return permission.signal;
    },
  };
}
