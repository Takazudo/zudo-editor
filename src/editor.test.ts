// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { createEditor } from "./index";

const mounted = new Set<ReturnType<typeof createEditor>>();

function mount(options: Omit<Parameters<typeof createEditor>[0], "parent"> = {}) {
  const parent = document.body.appendChild(document.createElement("div"));
  const onChange = vi.fn();
  const editor = createEditor({ parent, onChange, ...options });
  mounted.add(editor);
  const content = parent.querySelector<HTMLElement>(".cm-content")!;
  function key(key: string, shiftKey = false) {
    content.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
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

describe("document sessions", () => {
  it("isolates same-body switches, even when returning to an earlier id", () => {
    const id = {};
    const { editor, onChange } = mount({ documentId: id, text: "one" });
    editor.insert("!");
    const first = editor.signal;
    const handle = editor.trackRange({ from: 1, to: 4 });
    editor.switchDocument(id, "!one");
    expect(editor.signal).toBe(first);
    editor.switchDocument({}, "!one");
    expect(first.aborted).toBe(true);
    expect(handle.get()).toBeNull();
    expect(editor.undo()).toBe(false);
    expect(editor.getSelection()).toEqual({ anchor: 0, head: 0 });
    editor.switchDocument(id, "one");
    expect(editor.signal).not.toBe(first);
    expect(onChange.mock.calls).toEqual([["!one"]]);
    const last = editor.signal;
    editor.destroy();
    expect(last.aborted).toBe(true);
  });
  it("maps LF ranges and permanently removes touched markers", () => {
    const { editor, parent } = mount({ text: "a\r\n😀abc", diagnostics: true });
    const handle = editor.trackRange({ from: 2, to: 4 }, "pending");
    expect(parent.querySelector(".pending")?.textContent).toBe("😀");
    editor.setDiagnostics([{ line: 2, message: "Review" }]);
    expect(parent.querySelector('[title="Review"]')).toBeTruthy();
    editor.applyExternal("ab\n😀abc");
    expect(handle.get()).toEqual({ from: 3, to: 5 });
    editor.replace(5, 5, "!");
    expect(handle.get()).toBeNull();
    expect(parent.querySelector(".pending")).toBeNull();
    editor.undo();
    expect(handle.get()).toBeNull();
    editor.reveal(2, 3);
    expect(editor.getSelection().head).toBe(5);
    expect(() => editor.trackRange({ from: 4, to: 5 })).toThrow(RangeError);
  });
  it("classifies parsed Markdown", () => {
    const text = "[name](a) ![image](b) [ref][key] `[code](c)`\n\n~~~js\n[inside](x)\n~~~";
    const { editor } = mount({ text });
    for (const [word, kind] of Object.entries({
      name: "link",
      image: "image",
      ref: "reference",
      code: "code",
      inside: "code",
    }))
      expect(editor.linkAt(text.indexOf(word) + 1)?.kind).toBe(kind);
    expect(editor.linkAt(2)?.destination).toBe("a");
  });
  it("supports priority, fallback and composition guards", () => {
    const run = vi.fn(() => true);
    const { editor, key, content } = mount({
      commands: [
        { key: "F2", run },
        { key: "F2", priority: 5, run: () => false },
      ],
    });
    key("F2");
    content.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", isComposing: true, bubbles: true }));
    editor.configure({ readOnly: true });
    key("F2");
    expect(run).toHaveBeenCalledTimes(1);
    editor.configure({ commands: [{ key: "F2", run, allowReadOnly: true }] });
    key("F2");
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("portable presentation and state", () => {
  it("retains listeners, validates requested positions and isolates history", () => {
    const { content, editor, parent, key } = mount({ text: "first" });
    const listener = vi.fn();
    content.addEventListener("keydown", listener);
    editor.insert("!");
    editor.switchDocument("second", "😀\r\nabc", { selection: { anchor: 5, head: 3 }, scrollTop: 0 });
    expect(parent.querySelector(".cm-content")).toBe(content);
    expect(editor.getSelection()).toEqual({ anchor: 5, head: 3 });
    expect(editor.undo()).toBe(false);
    expect(() => editor.switchDocument("third", "😀", { selection: { anchor: 1, head: 1 } })).toThrow(
      RangeError,
    );
    expect(editor.getText()).toBe("😀\nabc");
    editor.switchDocument("last", "ok");
    key("F2");
    expect(listener).toHaveBeenCalledTimes(1);
  });
  it("reserves diagnostics and sorts identical labels by severity", () => {
    const { editor, parent } = mount({ text: "one\ntwo", diagnostics: true });
    expect(parent.querySelector(".zudo-diagnostics .cm-gutterElement")).toBeTruthy();
    editor.setDiagnostics([
      { line: 1, message: "Check", severity: "info" },
      { line: 1, message: "Check", severity: "error" },
      { line: 2, message: "Check", severity: "warning" },
    ]);
    expect(parent.querySelector("[data-severity=error]")?.getAttribute("aria-label")).toBe(
      "error: Check\ninfo: Check",
    );
    expect(parent.querySelector("[data-severity=warning]")).toBeTruthy();
    expect(parent.querySelector("[role=status]")?.textContent).toContain("info: Check");
  });
  it("opts out of hanging indent without losing continuation", () => {
    const { editor, content, key } = mount({ text: "- entry", hangingIndent: false });
    expect(content.querySelector(".cm-list-hanging-indent")).toBeNull();
    editor.setSelection({ anchor: 7, head: 7 });
    key("Enter");
    expect(editor.getText()).toBe("- entry\n- ");
  });
  it("distinguishes all heading levels alongside generic classes", () => {
    const { content } = mount({
      text: Array.from({ length: 6 }, (_, i) => "#".repeat(i + 1) + " Sample").join("\n"),
      tokenClasses: true,
    });
    for (let level = 1; level <= 6; level++)
      expect(content.querySelector(".zudo-md-heading" + level)).toBeTruthy();
  });
});

describe("pending clipboard permissions", () => {
  it("discards a captured paste across a read-only interval without aborting the document", () => {
    const { editor, parent, content, onChange } = mount({ text: "Draft" });
    const signal = editor.signal;
    content.dispatchEvent(new Event("paste", { bubbles: true, cancelable: true }));
    const pending = parent.querySelector("textarea")!;
    pending.value = "late";
    editor.configure({ readOnly: true });
    editor.configure({ readOnly: false });
    expect(pending.isConnected).toBe(false);
    expect(editor.signal).toBe(signal);
    expect(signal.aborted).toBe(false);
    expect(editor.getText()).toBe("Draft");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("preserves interception and ignores a permission change inside a declining handler", () => {
    let editor: ReturnType<typeof createEditor>;
    const onPaste = vi.fn(() => {
      editor.configure({ readOnly: true });
      editor.configure({ readOnly: false });
      return false;
    });
    const pane = mount({ onPaste });
    editor = pane.editor;
    pane.content.dispatchEvent(new Event("paste", { bubbles: true, cancelable: true }));
    expect(onPaste).toHaveBeenCalledTimes(1);
    expect(pane.parent.querySelector("textarea")).toBeNull();
  });
});

describe("atomic external changes", () => {
  it("dispatches once, maps untouched positions and preserves local undo and redo", () => {
    const onSelection = vi.fn();
    const { editor, onChange } = mount({ text: "A\nbody\nZ", onSelection });
    editor.setSelection({ anchor: 4, head: 4 });
    editor.insert("!");
    const pending = editor.trackRange({ from: 5, to: 5 });
    const touched = editor.trackRange({ from: 9, to: 9 });
    editor.setSelection({ anchor: 6, head: 3 });
    onChange.mockClear();
    onSelection.mockClear();
    const updates = vi.spyOn(EditorView.prototype, "update");
    expect(editor.applyExternalChanges({
      signal: editor.signal, base: editor.getText(),
      changes: [{ from: 0, to: 0, insert: "X\n" }, { from: 9, to: 9, insert: "\nY" }],
    })).toBe("applied");
    expect(onChange).not.toHaveBeenCalled();
    const transactions = updates.mock.calls.flatMap(([batch]) => batch).filter((tr) => tr.docChanged);
    updates.mockRestore();
    expect(transactions).toHaveLength(1);
    expect(onSelection.mock.calls).toEqual([[{ anchor: 8, head: 5 }]]);
    expect(pending.get()).toEqual({ from: 7, to: 7 });
    expect(touched.get()).toBeNull();
    expect(editor.getText()).toBe("X\nA\nbo!dy\nZ\nY");
    expect(editor.undo()).toBe(true);
    expect(editor.getText()).toBe("X\nA\nbody\nZ\nY");
    expect(editor.undo()).toBe(false);
    expect(editor.redo()).toBe(true);
    expect(editor.getText()).toBe("X\nA\nbo!dy\nZ\nY");
  });

  it("rejects an invalid second edit before applying the first", () => {
    const { editor, onChange } = mount({ text: "aa😀aa" });
    const first = { from: 0, to: 2, insert: "b" };
    const pending = editor.trackRange({ from: 1, to: 1 });
    for (const [from, to] of [[1, 2], [2, 3], [4, 2], [4, 7], [4.5, 5]] as const) {
      expect(() => editor.applyExternalChanges({
        signal: editor.signal, base: "aa😀aa", changes: [first, { from, to, insert: "" }],
      })).toThrow(RangeError);
    }
    for (const insert of ["\r\n", "\ud800"]) {
      expect(() => editor.applyExternalChanges({
        signal: editor.signal, base: "aa😀aa", changes: [first, { from: 4, to: 4, insert }],
      })).toThrow(RangeError);
    }
    expect(editor.getText()).toBe("aa😀aa");
    expect(pending.get()).toEqual({ from: 1, to: 1 });
    expect(onChange).not.toHaveBeenCalled();
    expect(editor.undo()).toBe(false);
  });

  it("uses input order at ties, including before a replacement in a read-only document", () => {
    const { editor, onChange } = mount({ text: "aaa", readOnly: true });
    const batch = { signal: editor.signal, base: "aaa" };
    expect(editor.applyExternalChanges({ ...batch, changes: [] })).toBe("unchanged");
    expect(editor.applyExternalChanges({ ...batch, changes: [
      { from: 1, to: 1, insert: "1" }, { from: 1, to: 1, insert: "😀" }, { from: 1, to: 2, insert: "2" },
    ] })).toBe("applied");
    expect(editor.getText()).toBe("a1😀2a");
    expect(onChange).not.toHaveBeenCalled();
    expect(editor.applyExternalChanges({ ...batch, changes: [] })).toBe("stale");
  });

  it("leaves composition retries to the caller and rejects cancelled sessions even after switching back", () => {
    const { editor, content } = mount({ documentId: "a", text: "same" });
    const batch = { signal: editor.signal, base: "same", changes: [{ from: 0, to: 0, insert: "!" }] };
    content.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    expect(editor.applyExternalChanges(batch)).toBe("composing");
    content.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    expect(editor.getText()).toBe("same");
    editor.switchDocument("b", "same");
    editor.switchDocument("a", "same");
    expect(batch.signal.aborted).toBe(true);
    expect(editor.applyExternalChanges(batch)).toBe("stale");
    expect(editor.getText()).toBe("same");
    const signal = editor.signal;
    editor.destroy();
    expect(editor.applyExternalChanges({ ...batch, signal })).toBe("stale");
  });
});
