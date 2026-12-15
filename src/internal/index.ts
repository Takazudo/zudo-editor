import { Decoration, GutterMarker, ViewPlugin, gutter, type ViewUpdate } from "@codemirror/view";
import { ensureSyntaxTree } from "@codemirror/language";
import type { markdown } from "@codemirror/lang-markdown";
import type { LinkContext, TextRange } from "../index.js";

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
  const listener = EditorView.updateListener.of((update) => {
    if (update.docChanged) onChange?.(update.state.doc.toString());
  });
  const state = EditorState.create({ doc: text, extensions: [extensions, listener] });
  return new EditorView({ state, parent });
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

export type Mark = TextRange & { className?: string; message?: string };
class DiagnosticMarker extends GutterMarker {
  constructor(readonly message: string) {
    super();
  }
  toDOM(view: EditorView) {
    const el = view.dom.ownerDocument.createElement("span");
    el.title = this.message;
    el.setAttribute("aria-label", this.message);
    el.textContent = "⚠";
    return el;
  }
}

export function tracking() {
  const marks = new Map<object, Mark>();
  const messages = new Map<number, string[]>();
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
              list.push(r.message);
              messages.set(line, list);
            }
          }
        }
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
  const diagnostics = gutter({
    class: "zudo-diagnostics",
    lineMarkerChange: () => true,
    lineMarker(view, line) {
      const list = messages.get(line.from);
      return list ? new DiagnosticMarker(list.join("\n")) : null;
    },
  });
  return { marks, plugin, diagnostics, refresh };
}
