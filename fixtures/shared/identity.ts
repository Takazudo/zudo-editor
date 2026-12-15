// Runtime proof that the package and the consumer share one CodeMirror installation.
// The consumer's own CodeMirror imports are used only by these checks, never by the
// public API: the editor view is located through the DOM.
import { createEditor } from "@takazudo/zudo-editor";
import { undo } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { type Checks, equal, host } from "./harness";

export async function identityChecks(checks: Checks): Promise<void> {
  await checks.run("single CodeMirror state and view instance at runtime", () => {
    const parent = host("identity");
    const calls: string[] = [];
    const editor = createEditor({ parent, text: "# Title\n\n- item\n", onChange: (text) => calls.push(text) });
    const view = EditorView.findFromDOM(parent);
    if (!view) throw new Error("the consumer's EditorView cannot find the package view");
    equal(view instanceof EditorView, true, "view instanceof consumer EditorView");
    equal(view.state instanceof EditorState, true, "state instanceof consumer EditorState");

    editor.configure({ readOnly: true });
    equal(view.state.facet(EditorState.readOnly), true, "consumer readOnly facet sees package configuration");
    editor.configure({ readOnly: false });
    equal(view.state.facet(EditorState.readOnly), false, "facet after reconfigure");

    const tree = ensureSyntaxTree(view.state, view.state.doc.length, 1000);
    equal(tree?.topNode.name, "Document", "consumer language package reads the package Markdown parse");

    view.dispatch({ changes: { from: 0, insert: "Z" } });
    equal(calls, ["Z# Title\n\n- item\n"], "package listener sees a consumer transaction");
    equal(undo(view), true, "consumer undo command uses the package history");
    equal(editor.getText(), "# Title\n\n- item\n", "text after consumer undo");
    editor.destroy();
  });
}
