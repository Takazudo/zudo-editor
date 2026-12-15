// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEditor } from "./index";

const mounted = new Set<ReturnType<typeof createEditor>>();

function mount(options: Omit<Parameters<typeof createEditor>[0], "parent"> = {}) {
  const parent = document.body.appendChild(document.createElement("div"));
  const onChange = vi.fn();
  const editor = createEditor({ parent, onChange, ...options });
  mounted.add(editor);
  const content = parent.querySelector<HTMLElement>(".cm-content")!;
  function key(key: string, shiftKey = false) {
    content.dispatchEvent(
      new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }),
    );
  }
  return { editor, parent, content, onChange, key };
}

afterEach(() => {
  for (const editor of mounted) editor.destroy();
  mounted.clear();
  document.body.replaceChildren();
});

describe("createEditor in a plain DOM host", () => {
  it("reports each local edit once and replaces a reversed UTF-16 selection", () => {
    const { editor, onChange } = mount();
    expect(editor.getText()).toBe("");
    editor.insert("# 日本語\r\n😀");
    expect(editor.getText()).toBe("# 日本語\n😀");
    editor.setSelection({ anchor: 8, head: 6 });
    editor.insert("🌸");
    editor.replace(2, 5, "春");
    expect(editor.getText()).toBe("# 春\n🌸");
    expect(onChange.mock.calls).toEqual([["# 日本語\n😀"], ["# 日本語\n🌸"], ["# 春\n🌸"]]);
  });

  it("maps a reversed selection across external changes without echo or undo entries", () => {
    const { editor, onChange } = mount({ text: "😀\r\n本文" });
    editor.setSelection({ anchor: 5, head: 3 });
    editor.applyExternal("😀\r\n本文");
    expect(editor.getSelection()).toEqual({ anchor: 5, head: 3 });
    editor.applyExternal("# 😁\r\n本文");
    expect(editor.getText()).toBe("# 😁\n本文");
    expect(editor.getSelection()).toEqual({ anchor: 7, head: 5 });
    expect(editor.undo()).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("maps local history over a remote prefix and keeps panes isolated", () => {
    const first = mount({ text: "本文" });
    const second = mount({ text: "本文" });
    first.editor.setSelection({ anchor: 2, head: 2 });
    first.editor.insert("!");
    first.editor.applyExternal("前\n本文!");
    expect(first.editor.undo()).toBe(true);
    expect(first.editor.getText()).toBe("前\n本文");
    expect(first.editor.redo()).toBe(true);
    expect(first.onChange.mock.calls).toEqual([["本文!"], ["前\n本文"], ["前\n本文!"]]);
    expect(second.editor.getText()).toBe("本文");
    expect(second.editor.undo()).toBe(false);
    expect(second.onChange).not.toHaveBeenCalled();
  });

  it("hydrates while locked and blocks API edits, list keys, and undo in read-only mode", () => {
    const { editor, onChange, key, content } = mount({ readOnly: true });
    editor.focus();
    expect(editor.hasFocus()).toBe(true);
    editor.applyExternal("- item");
    editor.setSelection({ anchor: 6, head: 6 });
    editor.insert("!");
    editor.replace(0, 1, "+");
    key("Enter");
    key("Tab");
    expect(content.getAttribute("contenteditable")).toBe("false");
    expect(editor.getText()).toBe("- item");
    expect(onChange).not.toHaveBeenCalled();
    editor.configure({ readOnly: false });
    editor.insert("!");
    editor.configure({ readOnly: true });
    expect(editor.undo()).toBe(false);
    expect(editor.getText()).toBe("- item!");
    editor.configure({ readOnly: false });
    expect(editor.undo()).toBe(true);
    expect(editor.getText()).toBe("- item");
  });

  it("preserves focus, selection, and history through theme, gutter and wrap changes", () => {
    const { editor, parent, content, onChange } = mount({
      dark: false,
      lineNumbers: false,
      wrap: false,
    });
    editor.focus();
    editor.insert("春\n夏");
    const selection = { anchor: 3, head: 0 };
    editor.setSelection(selection);
    const initialTheme = parent.querySelector(".cm-editor")!.className;
    expect(content.classList.contains("cm-lineWrapping")).toBe(false);
    expect(parent.querySelector(".cm-lineNumbers")).toBeNull();
    editor.configure({ dark: true, lineNumbers: true, wrap: true });
    expect(parent.querySelector(".cm-editor")!.className).not.toBe(initialTheme);
    expect(parent.querySelector(".cm-lineNumbers")).not.toBeNull();
    expect(content.classList.contains("cm-lineWrapping")).toBe(true);
    const darkTheme = parent.querySelector(".cm-editor")!.className;
    editor.configure({ dark: false });
    editor.configure({ dark: true });
    expect(parent.querySelector(".cm-editor")!.className).toBe(darkTheme);
    editor.configure({ lineNumbers: false });
    expect(parent.querySelector(".cm-lineNumbers")).toBeNull();
    expect(content.classList.contains("cm-lineWrapping")).toBe(true);
    expect(parent.querySelector(".cm-content")).toBe(content);
    expect(editor.hasFocus()).toBe(true);
    expect(editor.getSelection()).toEqual(selection);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(editor.undo()).toBe(true);
    expect(editor.getText()).toBe("");
  });

  it("continues and exits a list and indents one level in each direction", () => {
    const { editor, key } = mount({ text: "- 親" });
    editor.setSelection({ anchor: 3, head: 3 });
    key("Enter");
    expect(editor.getText()).toBe("- 親\n- ");
    editor.insert("子");
    key("Tab");
    expect(editor.getText()).toBe("- 親\n  - 子");
    key("Tab", true);
    expect(editor.getText()).toBe("- 親\n- 子");
    key("Enter");
    key("Enter");
    expect(editor.getText()).toBe("- 親\n- 子\n");
  });

  it("uses plain line breaks when Markdown is disabled", () => {
    const { editor, key } = mount({ text: "- 親", markdown: false });
    editor.setSelection({ anchor: 3, head: 3 });
    key("Enter");
    expect(editor.getText()).toBe("- 親\n");
  });

  it("commits a synthetic composition DOM edit once", async () => {
    const { editor, content, onChange } = mount({ text: "あい" });
    editor.focus();
    content.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    const text = document.createTextNode("愛");
    content.querySelector(".cm-line")!.replaceChildren(text);
    document.getSelection()!.collapse(text, 1);
    content.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "愛" }));
    await Promise.resolve();
    expect(editor.getText()).toBe("愛");
    expect(onChange.mock.calls).toEqual([["愛"]]);
  });

  it("releases the same host on repeated mount and destroy", () => {
    const parent = document.body.appendChild(document.createElement("div"));
    const onChange = vi.fn();
    for (let i = 0; i < 3; i++) {
      const editor = createEditor({ parent, onChange });
      expect(parent.querySelectorAll(".cm-editor")).toHaveLength(1);
      editor.insert(String(i));
      editor.destroy();
      editor.destroy();
      editor.insert("late edit");
      editor.applyExternal("late sync");
      expect(parent.childElementCount).toBe(0);
    }
    expect(onChange.mock.calls).toEqual([["0"], ["1"], ["2"]]);
  });
});
