// Composer-shaped Markdown source editor: an externally controlled value, local edits
// reported upward, formatting commands and an identity (document key) that can change.
import { createEditor, type Editor } from "@takazudo/zudo-editor";
import { toggleLinePrefix, toggleWrap } from "./markdown-formatting";

export interface MarkdownSourceOptions {
  continueMarkup?: boolean;
  parent: HTMLElement;
  identity: string;
  value: string;
  onValueChange: (identity: string, value: string) => void;
}

export type FormatCommand = "bold" | "italic" | "code" | "heading" | "bullet";

export function createMarkdownSource({ parent, identity, value, onValueChange, continueMarkup = false }: MarkdownSourceOptions) {
  let currentIdentity = identity;
  const mount = (key: string, text: string) =>
    createEditor({
      parent, text,
      markdownKeys: continueMarkup ? "continue-markup" : "list-indent",
      tokenClasses: continueMarkup,
      onChange: (next) => onValueChange(key, next),
    });
  let editor: Editor = mount(identity, value);

  return {
    get editor() {
      return editor;
    },
    get identity() {
      return currentIdentity;
    },
    /** A new value for the same document, for example from a store or another window. */
    setValue(next: string) {
      editor.applyExternal(next);
    },
    /** A different document: never reuse the view, so history cannot leak across documents. */
    setIdentity(key: string, text: string) {
      if (key === currentIdentity) return this.setValue(text);
      editor.destroy();
      currentIdentity = key;
      editor = mount(key, text);
    },
    format(command: FormatCommand) {
      if (command === "bold") toggleWrap(editor, "**");
      else if (command === "italic") toggleWrap(editor, "_");
      else if (command === "code") toggleWrap(editor, "`");
      else if (command === "heading") toggleLinePrefix(editor, "# ");
      else toggleLinePrefix(editor, "- ");
    },
    destroy() {
      editor.destroy();
    },
  };
}
