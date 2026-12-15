// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { createEditor, type Editor } from "./index";

let editor: Editor;
function mount(text = "") {
  const onChange = vi.fn(() => editor.getSelection());
  editor = createEditor({ parent: document.createElement("div"), text, onChange });
  return onChange;
}
afterEach(() => editor.destroy());

it("groups typing separately on both sides of consecutive formatting commands", () => {
  const changed = mount();
  editor.insert("日");
  editor.insert("😀");
  const original = { anchor: 3, head: 0 };
  editor.setSelection(original);
  const bold = { anchor: 5, head: 2 };
  editor.replace(0, 3, "**日😀**", { selection: bold, scrollIntoView: true });
  expect(changed).toHaveBeenCalledTimes(3);
  expect(changed).toHaveLastReturnedWith(bold);
  const italic = { anchor: 6, head: 3 };
  editor.replace(2, 5, "*日😀*", { selection: italic });
  editor.insert("a");
  editor.insert("b");
  const steps = [
    ["***日😀***", italic],
    ["**日😀**", bold],
    ["日😀", original],
    ["", { anchor: 0, head: 0 }],
  ] as const;
  for (const [text, selection] of steps) {
    expect(editor.undo()).toBe(true);
    expect(editor.getText()).toBe(text);
    expect(editor.getSelection()).toEqual(selection);
  }
  expect(editor.undo()).toBe(false);
  // Redo of typing restores its caret, before the manual selection for bold.
  expect(editor.redo()).toBe(true);
  expect(editor.getText()).toBe("日😀");
  expect(editor.getSelection()).toEqual({ anchor: 3, head: 3 });
  for (const [text, selection] of steps.slice(0, 2).reverse()) {
    expect(editor.redo()).toBe(true);
    expect(editor.getText()).toBe(text);
    expect(editor.getSelection()).toEqual(selection);
  }
  expect(editor.redo()).toBe(true);
  expect(editor.getText()).toBe("***ab***");
});

it("selects a placeholder and maps its undo across silent external updates", () => {
  const changed = mount();
  editor.applyExternal("end");
  editor.replace(0, 0, "**text**", { selection: { anchor: 2, head: 6 } });
  expect(editor.getSelection()).toEqual({ anchor: 2, head: 6 });
  editor.applyExternal("**text**end!");
  expect(changed).toHaveBeenCalledTimes(1);
  editor.undo();
  expect(editor.getText()).toBe("end!");
  expect(editor.undo()).toBe(false);
});

it("uses normalized offsets through the beginning of the next line", () => {
  mount("a\nb\nc");
  editor.setSelection({ anchor: 0, head: 4 });
  editor.replace(0, 4, "> a\r\n> b\r\n", { selection: { anchor: 0, head: 8 } });
  expect(editor.getText()).toBe("> a\n> b\nc");
  expect(editor.getSelection()).toEqual({ anchor: 0, head: 8 });
});

it("rejects split surrogate boundaries atomically and ignores inactive commands", () => {
  const changed = mount("😀");
  const format = { selection: { anchor: 1, head: 1 } };
  expect(() => editor.replace(1, 2, "x", format)).toThrow(RangeError);
  expect(() => editor.replace(0, 2, "😁", format)).toThrow(RangeError);
  editor.configure({ readOnly: true });
  editor.replace(0, 2, "x", format);
  editor.configure({ readOnly: false });
  expect(editor.getText()).toBe("😀");
  expect(editor.undo()).toBe(false);
  editor.destroy();
  editor.replace(0, 2, "x", format);
  expect(changed).not.toHaveBeenCalled();
});
