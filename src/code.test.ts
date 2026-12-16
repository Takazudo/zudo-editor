// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { forceParsing } from "@codemirror/language";
import { createCodeEditor, sgCodeTheme, type CodeEditor, type CodeEditorOptions } from "./code.js";

const mounted: CodeEditor[] = [];

function mount(options: Omit<CodeEditorOptions, "parent">): { parent: HTMLElement; editor: CodeEditor } {
  const parent = document.createElement("div");
  document.body.append(parent);
  const editor = createCodeEditor({ parent, ...options });
  mounted.push(editor);
  return { parent, editor };
}

function highlightedText(parent: HTMLElement): string {
  return [...parent.querySelectorAll(".cm-line span[class]")].map((span) => span.textContent).join(" ");
}

function gutterBackgroundRules(parent: HTMLElement): string[] {
  const editor = parent.querySelector<HTMLElement>(".cm-editor");
  if (!editor) return [];
  const css = [...document.querySelectorAll("style")].map((style) => style.textContent ?? "").join("\n");
  const rules: string[] = [];
  for (const match of css.matchAll(/\.(ͼ[0-9a-z]+) \.cm-gutters \{([^}]*)\}/g)) {
    const scope = match[1];
    const body = match[2];
    const background = body?.match(/background-color:\s*([^;]+)/);
    if (background && scope && editor.classList.contains(scope)) rules.push(background[1]!.trim());
  }
  return rules;
}

afterEach(() => {
  for (const editor of mounted.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe("createCodeEditor", () => {
  it.each([
    {
      language: "tsx" as const,
      editable: false,
      text: 'const title: string = "Hello";\nconst element = <h1>{title}</h1>;',
      token: "const",
    },
    {
      language: "css" as const,
      editable: true,
      text: ".example { color: red; padding: 12px; }",
      token: "color",
    },
  ])("highlights $language", ({ language, editable, text, token }) => {
    const onChange = vi.fn();
    const { parent, editor } = mount({ language, editable, text, onChange });
    const view = EditorView.findFromDOM(parent);
    expect(view).toBeTruthy();
    expect(forceParsing(view!, text.length)).toBe(true);
    expect(highlightedText(parent)).toContain(token);
    expect(view!.state.facet(EditorState.readOnly)).toBe(!editable);
    expect(parent.querySelector(".cm-content")?.getAttribute("contenteditable")).toBe(String(editable));
    expect(parent.querySelector(".cm-foldGutter")).toBeNull();

    if (editable) {
      const next = ".example { color: blue; margin: 24px; }";
      editor.replace(0, editor.getText().length, next);
      expect(forceParsing(view!, next.length)).toBe(true);
      expect(onChange).toHaveBeenCalledExactlyOnceWith(next);
      expect(highlightedText(parent)).toContain("margin");
    } else {
      editor.replace(0, 1, "X");
      expect(editor.getText()).toBe(text);
      expect(onChange).not.toHaveBeenCalled();
    }
  });

  it("keeps read-only content out of the tab order and omits a missing label", () => {
    const { parent } = mount({ language: "tsx", text: "const a = 1;" });
    const content = parent.querySelector(".cm-content");
    expect(content?.getAttribute("role")).toBe("textbox");
    expect(content?.getAttribute("contenteditable")).toBe("false");
    expect(content?.hasAttribute("tabindex")).toBe(false);
    expect(content?.hasAttribute("aria-label")).toBe(false);
    expect(parent.querySelector(".cm-activeLine")).toBeNull();
    expect(parent.querySelector(".cm-activeLineGutter")).toBeNull();
    expect(parent.querySelector(".cm-lineNumbers")).not.toBeNull();
    expect(content?.classList.contains("cm-lineWrapping")).toBe(true);
  });

  it("sets aria-label only when label is a string, including an empty string", () => {
    const labeled = mount({ language: "tsx", text: "const a = 1;", label: "Source code for Card: Default" });
    expect(labeled.parent.querySelector(".cm-content")?.getAttribute("aria-label")).toBe("Source code for Card: Default");
    const empty = mount({ language: "css", text: "a{}", label: "" });
    expect(empty.parent.querySelector(".cm-content")?.getAttribute("aria-label")).toBe("");
  });

  it("highlights the active line only while editable", () => {
    const { parent } = mount({ language: "tsx", text: "const a = 1;\nconst b = 2;", editable: true, lineNumbers: true });
    expect(parent.querySelector(".cm-activeLine")).not.toBeNull();
    expect(parent.querySelector(".cm-activeLineGutter")).not.toBeNull();
    expect(parent.querySelector(".cm-content")?.getAttribute("contenteditable")).toBe("true");
  });

  it("omits line numbers and wrapping when disabled", () => {
    const { parent } = mount({ language: "css", text: "a { color: red }", lineNumbers: false, wrap: false, editable: true });
    expect(parent.querySelector(".cm-lineNumbers")).toBeNull();
    expect(parent.querySelector(".cm-content")?.classList.contains("cm-lineWrapping")).toBe(false);
    expect(parent.querySelector(".cm-activeLine")).not.toBeNull();
  });

  it("uses sgCodeTheme variables and lets a later extension win on the gutter", () => {
    expect(sgCodeTheme).toEqual({
      fg: "var(--sg-code-fg)",
      bg: "var(--sg-code-bg)",
      cursor: "var(--sg-code-cursor)",
      selectionBg: "var(--sg-code-selection-bg)",
      gutterFg: "var(--sg-code-gutter-fg)",
      gutterBg: "var(--sg-code-gutter-bg)",
      activeLineBg: "var(--sg-code-active-line-bg)",
      keyword: "var(--sg-code-keyword)",
      string: "var(--sg-code-string)",
      number: "var(--sg-code-number)",
      comment: "var(--sg-code-comment)",
      function: "var(--sg-code-function)",
      property: "var(--sg-code-property)",
      type: "var(--sg-code-type)",
      tag: "var(--sg-code-tag)",
      attribute: "var(--sg-code-attribute)",
    });
    const defaults = gutterBackgroundRules(mount({ language: "tsx", text: "const a = 1;" }).parent);
    expect(defaults.at(-1)).toBe("var(--sg-code-gutter-bg)");

    const host = gutterBackgroundRules(
      mount({
        language: "tsx",
        text: "const a = 1;",
        extensions: [EditorView.theme({ ".cm-gutters": { backgroundColor: "rgb(1, 2, 3)" } })],
      }).parent,
    );
    expect(host).toContain("var(--sg-code-gutter-bg)");
    expect(host.at(-1)).toBe("rgb(1, 2, 3)");
  });

  it("applies a caller theme and appends extensions after it", () => {
    const { parent } = mount({
      language: "css",
      text: "a{}",
      theme: { ...sgCodeTheme, gutterBg: "rgb(4, 5, 6)" },
      extensions: [EditorView.theme({ ".cm-gutters": { backgroundColor: "rgb(7, 8, 9)" } })],
    });
    const rules = gutterBackgroundRules(parent);
    expect(rules).toContain("rgb(4, 5, 6)");
    expect(rules.at(-1)).toBe("rgb(7, 8, 9)");
  });

  it("destroys the view once", () => {
    const { parent, editor } = mount({ language: "tsx", text: "const a = 1;", editable: true });
    editor.destroy();
    editor.destroy();
    expect(parent.querySelector(".cm-editor")).toBeNull();
    editor.replace(0, 1, "X");
    expect(editor.getText()).toBe("const a = 1;");
  });
});
