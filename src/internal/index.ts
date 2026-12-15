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
