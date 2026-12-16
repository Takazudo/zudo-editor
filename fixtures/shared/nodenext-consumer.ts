// Compiles the public declarations under strict Node ESM resolution.
import { createEditor, type Editor, type EditorOptions, type Selection } from "@takazudo/zudo-editor";
import { createCodeEditor, sgCodeTheme, type CodeEditor, type Extension } from "@takazudo/zudo-editor/code";
import { fencedTokenClasses } from "@takazudo/zudo-editor/editing";
import { computeMinimalContentChange, type MinimalContentChange } from "@takazudo/zudo-editor/document";

export function mountCode(parent: HTMLElement, extensions: readonly Extension[]): CodeEditor {
  return createCodeEditor({
    parent,
    text: "const ready = true;",
    language: "tsx",
    editable: false,
    theme: sgCodeTheme,
    extensions,
  });
}

export function mount(options: EditorOptions): Editor {
  const editor = createEditor(options);
  const selection: Selection = editor.getSelection();
  const change: MinimalContentChange | null = computeMinimalContentChange(editor.getText(), "next");
  void selection;
  void change;
  return editor;
}

export const codeStyles: Record<"comment" | "keyword" | "type" | "string" | "number" | "other", string> =
  fencedTokenClasses;
