// Public TSX/CSS entry. Import it from the browser. Module evaluation does not
// touch the DOM, so a server can load the module and call createCodeEditor later.
import { EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { css } from "@codemirror/lang-css";
import { codeTheme, sgCodeTheme, type CodeEditorTheme } from "./code-theme.js";

/**
 * ADR 2 exception: hosts keep passing CodeMirror extensions through this entry.
 * EditorView is not exported.
 */
export type { Extension };
export type { CodeEditorTheme };
export { sgCodeTheme };

export type CodeLanguage = "tsx" | "css";

export interface CodeEditorOptions {
  parent: HTMLElement;
  text: string;
  language: CodeLanguage;
  /** Default false. */
  editable?: boolean;
  /** Default true. */
  lineNumbers?: boolean;
  /** Default true. */
  wrap?: boolean;
  /** Sets aria-label on .cm-content. Omitted unless this is a string. */
  label?: string;
  onChange?: (text: string) => void;
  /**
   * Appended after the low-precedence theme so equal-specificity rules win.
   * Read once at creation.
   */
  extensions?: readonly Extension[];
  /** Default is sgCodeTheme (`var(--sg-code-*)`). */
  theme?: CodeEditorTheme;
}

export interface CodeEditor {
  getText(): string;
  /** No-op when read-only or after destroy. Notifies onChange when the text changes. */
  replace(from: number, to: number, insert: string): void;
  destroy(): void;
}

function languageExtension(language: CodeLanguage): Extension {
  if (language === "tsx") return javascript({ jsx: true, typescript: true });
  if (language === "css") return css();
  throw new Error(`Unsupported code language: ${String(language)}`);
}

export function createCodeEditor(options: CodeEditorOptions): CodeEditor {
  const editable = options.editable ?? false;
  const showLines = options.lineNumbers ?? true;
  const wrap = options.wrap ?? true;
  const extensions: Extension[] = [];
  if (showLines) extensions.push(lineNumbers());
  extensions.push(
    history(),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    languageExtension(options.language),
    codeTheme(options.theme ?? sgCodeTheme),
  );
  if (wrap) extensions.push(EditorView.lineWrapping);
  extensions.push(EditorState.readOnly.of(!editable), EditorView.editable.of(!!editable));
  if (editable) extensions.push(highlightActiveLine(), highlightActiveLineGutter());
  if (typeof options.label === "string") {
    extensions.push(EditorView.contentAttributes.of({ "aria-label": options.label }));
  }
  if (options.onChange) {
    const onChange = options.onChange;
    extensions.push(
      EditorView.updateListener.of((update) => {
        if (update.docChanged) onChange(update.state.doc.toString());
      }),
    );
  }
  if (options.extensions) extensions.push(...options.extensions);

  const view = new EditorView({
    state: EditorState.create({ doc: options.text, extensions }),
    parent: options.parent,
  });
  let destroyed = false;
  return {
    getText: () => view.state.doc.toString(),
    replace(from, to, insert) {
      if (destroyed || !editable) return;
      view.dispatch({ changes: { from, to, insert } });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      view.destroy();
    },
  };
}
