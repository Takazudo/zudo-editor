// Shared acceptance checks. They use only the supported public API.
import { createEditor, type Editor } from "@takazudo/zudo-editor";
import { createCodeEditor } from "@takazudo/zudo-editor/code";
import { computeMinimalContentChange } from "@takazudo/zudo-editor/document";
import { type Checks, editorCount, equal, host } from "./harness";

function tracked(
  parent: HTMLElement,
  text: string,
  extra: Partial<Parameters<typeof createEditor>[0]> = {},
) {
  const calls: string[] = [];
  const editor = createEditor({ parent, text, onChange: (value) => calls.push(value), ...extra });
  return { editor, calls };
}

export async function sharedAcceptance(checks: Checks): Promise<void> {
  await checks.run("switch identical drafts and invalidate pending work", () => {
    const parent = host("sessions");
    const selections: number[] = [];
    const { editor, calls } = tracked(parent, "[draft](url)", {
      documentId: {},
      onSelection: ({ head }) => selections.push(head),
    });
    equal(editor.linkAt(3)?.destination, "url", "inline destination");
    const marker = editor.trackRange({ from: 1, to: 6 }, "pending");
    editor.insert("!");
    equal(marker.get(), { from: 2, to: 7 }, "mapped marker");
    equal(calls, ["![draft](url)"], "immediate body");
    editor.applyExternal(editor.getText());
    equal(editor.linkAt(3)?.kind, "image", "image context");
    const signal = editor.signal;
    editor.switchDocument({}, editor.getText());
    equal(signal.aborted, true, "old lifetime");
    equal(marker.get(), null, "old marker");
    equal(editor.undo(), false, "clean history");
    equal(selections.at(-1), 0, "reset selection");
    equal(calls.length, 1, "silent switch");
    editor.destroy();
  });

  await checks.run("atomic formatting and validation", () => {
    const parent = host("format");
    const { editor, calls } = tracked(parent, "", {
      contentAttributes: { "aria-label": "Body", "aria-invalid": "true" },
    });
    editor.insert("日😀");
    editor.setSelection({ anchor: 3, head: 0 });
    editor.replace(0, 3, "**日😀**", { selection: { anchor: 5, head: 2 }, scrollIntoView: true });
    editor.focus();
    editor.configure({ contentAttributes: { "aria-label": "Body" } });
    equal(
      parent.querySelector('[aria-label="Body"]')?.hasAttribute("aria-invalid"),
      false,
      "removed validation",
    );
    equal(editor.hasFocus(), true, "focus retained");
    equal(calls, ["日😀", "**日😀**"], "silent configure");
    editor.undo();
    equal(editor.getSelection(), { anchor: 3, head: 0 }, "undo range");
    editor.undo();
    equal(editor.getText(), "", "undo typing");
    editor.redo();
    editor.redo();
    equal(editor.getSelection(), { anchor: 5, head: 2 }, "redo range");
    editor.destroy();
  });

  await checks.run("creation, text retrieval and destruction", () => {
    const parent = host("lifecycle");
    const { editor, calls } = tracked(parent, "# Title\n");
    equal(editorCount(parent), 1, "mounted views");
    equal(editor.getText(), "# Title\n", "initial text");
    editor.destroy();
    editor.destroy();
    equal(editorCount(parent), 0, "views after destroy");
    editor.insert("late");
    equal(editor.undo(), false, "undo after destroy");
    equal(calls.length, 0, "notifications after destroy");
  });

  await checks.run("Japanese text, emoji and normalized line endings", () => {
    const parent = host("unicode");
    const { editor, calls } = tracked(parent, "日本語\r\n🎉絵文字\rend");
    equal(editor.getText(), "日本語\n🎉絵文字\nend", "normalized initial text");
    editor.setSelection({ anchor: 6, head: 6 });
    editor.insert("語");
    equal(editor.getText(), "日本語\n🎉語絵文字\nend", "insert after a surrogate pair");
    equal(editor.getSelection(), { anchor: 7, head: 7 }, "UTF-16 selection after insert");
    editor.applyExternal("日本語\r\n🎉語絵文字\r\nend\r\n😀");
    equal(editor.getText(), "日本語\n🎉語絵文字\nend\n😀", "normalized external text");
    equal(calls, ["日本語\n🎉語絵文字\nend"], "only the local edit notified");
    editor.destroy();
  });

  await checks.run("forward and reversed selections survive external changes", () => {
    const parent = host("selection");
    const { editor } = tracked(parent, "hello world");
    editor.setSelection({ anchor: 2, head: 5 });
    equal(editor.getSelection(), { anchor: 2, head: 5 }, "forward selection");
    editor.setSelection({ anchor: 8, head: 6 });
    equal(editor.getSelection(), { anchor: 8, head: 6 }, "reversed selection");
    editor.applyExternal("XX hello world");
    equal(
      editor.getSelection(),
      { anchor: 11, head: 9 },
      "reversed selection mapped through a prefix",
    );
    editor.setSelection({ anchor: 3, head: 8 });
    editor.applyExternal("XX hello world!");
    equal(editor.getSelection(), { anchor: 3, head: 8 }, "forward selection kept across a suffix");
    editor.destroy();
  });

  await checks.run("external changes do not echo through onChange", () => {
    const parent = host("echo");
    const { editor, calls } = tracked(parent, "a");
    editor.applyExternal("ab");
    editor.applyExternal("ab");
    editor.applyExternal("abc");
    equal(calls.length, 0, "external notifications");
    editor.setSelection({ anchor: 3, head: 3 });
    editor.insert("d");
    equal(calls, ["abcd"], "one notification per local update");
    editor.destroy();
  });

  await checks.run("atomic external changes preserve selection, pending upload and history", () => {
    const parent = host("external-batch");
    const selections: number[] = [];
    const { editor, calls } = tracked(parent, "A\nbody\nZ", {
      onSelection: ({ head }) => selections.push(head),
    });
    editor.setSelection({ anchor: 4, head: 4 });
    editor.insert("!");
    const upload = editor.trackRange({ from: 5, to: 5 });
    editor.setSelection({ anchor: 6, head: 3 });
    selections.length = 0;
    const batch = { signal: editor.signal, base: editor.getText() };
    const first = { from: 0, to: 0, insert: "X\n" };
    let rejected = false;
    try {
      editor.applyExternalChanges({ ...batch, changes: [first, { from: 9, to: 10, insert: "" }] });
    } catch (error) {
      rejected = error instanceof RangeError;
    }
    equal(rejected, true, "reject invalid tail");
    equal(editor.getText(), batch.base, "no partial edit");
    equal(editor.applyExternalChanges({
      ...batch, changes: [first, { from: 9, to: 9, insert: "\nY" }],
    }), "applied", "one batch");
    equal(selections, [5], "one selection update");
    equal(editor.getSelection(), { anchor: 8, head: 5 }, "backward selection");
    equal(upload.get(), { from: 7, to: 7 }, "pending upload");
    equal(calls, [batch.base], "only local change");
    equal(editor.getText(), "X\nA\nbo!dy\nZ\nY", "both inserts");
    equal(editor.undo(), true, "undo");
    equal(editor.getText(), "X\nA\nbody\nZ\nY", "both inserts survive");
    equal(editor.redo(), true, "redo");
    equal(editor.getText(), "X\nA\nbo!dy\nZ\nY", "local edit restored");
    editor.destroy();
    parent.remove();
  });

  await checks.run("external synchronization keeps local undo history", () => {
    const parent = host("history");
    const { editor, calls } = tracked(parent, "abc");
    editor.setSelection({ anchor: 3, head: 3 });
    editor.insert("d");
    editor.applyExternal("Xabcd");
    equal(editor.undo(), true, "undo local edit");
    equal(editor.getText(), "Xabc", "external change preserved by undo");
    equal(editor.undo(), false, "external change is not an undo step");
    equal(editor.redo(), true, "redo local edit");
    equal(editor.getText(), "Xabcd", "after redo");
    equal(calls, ["abcd", "Xabc", "Xabcd"], "local, undo and redo notifications");
    editor.destroy();
  });

  await checks.run("editing, replacement, undo, redo and read-only", () => {
    const parent = host("editing");
    const { editor, calls } = tracked(parent, "hello world");
    editor.replace(0, 5, "HELLO");
    editor.setSelection({ anchor: 11, head: 11 });
    editor.insert("!");
    equal(editor.getText(), "HELLO world!", "after edits");
    equal(editor.undo(), true, "undo insert");
    equal(editor.undo(), true, "undo replace");
    equal(editor.getText(), "hello world", "after undo");
    equal(editor.redo(), true, "redo replace");
    equal(editor.getText(), "HELLO world", "after redo");
    editor.configure({ readOnly: true });
    editor.insert("x");
    editor.replace(0, 1, "y");
    equal(editor.undo(), false, "undo while read-only");
    equal(editor.getText(), "HELLO world", "read-only text unchanged");
    editor.applyExternal("HELLO world, hydrated");
    equal(editor.getText(), "HELLO world, hydrated", "hydration while read-only");
    const content = parent.querySelector(".cm-content")!;
    equal(content.getAttribute("contenteditable"), "false", "read-only DOM");
    editor.configure({ readOnly: false });
    equal(content.getAttribute("contenteditable"), "true", "editable DOM");
    equal(calls.length, 5, "local notifications only");
    editor.destroy();
  });

  await checks.run("remounting does not leak history or stale callbacks", () => {
    const parent = host("remount");
    const first = tracked(parent, "first");
    first.editor.setSelection({ anchor: 5, head: 5 });
    first.editor.insert("!");
    first.editor.destroy();
    const second = tracked(parent, "second");
    equal(editorCount(parent), 1, "one view after remount");
    equal(second.editor.undo(), false, "no inherited history");
    second.editor.setSelection({ anchor: 6, head: 6 });
    second.editor.insert("?");
    equal(first.calls, ["first!"], "old callback silent");
    equal(second.calls, ["second?"], "new callback");
    second.editor.destroy();
  });

  await checks.run("code entry highlights TSX and edits CSS", () => {
    const sourceParent = host("code-source");
    const source = createCodeEditor({
      parent: sourceParent,
      text: 'const title: string = "Hello";',
      language: "tsx",
      label: "Source",
    });
    const sourceContent = sourceParent.querySelector(".cm-content");
    equal(sourceContent?.getAttribute("contenteditable"), "false", "read-only content");
    equal(sourceContent?.getAttribute("aria-label"), "Source", "source label");
    equal(sourceContent?.hasAttribute("tabindex"), false, "no extra tabindex");
    equal(sourceParent.querySelector(".cm-activeLine"), null, "read-only active line");
    const tsxTokens = [...sourceParent.querySelectorAll(".cm-line span[class]")].map((span) => span.textContent).join(" ");
    equal(tsxTokens.includes("const"), true, "tsx token");
    source.replace(0, 1, "X");
    equal(source.getText(), 'const title: string = "Hello";', "read-only replace");
    source.destroy();
    source.destroy();
    equal(editorCount(sourceParent), 0, "source destroyed");

    const calls: string[] = [];
    const liveParent = host("code-live");
    const live = createCodeEditor({
      parent: liveParent,
      text: ".example { color: red; }",
      language: "css",
      editable: true,
      onChange: (text) => calls.push(text),
    });
    equal(liveParent.querySelector(".cm-content")?.getAttribute("contenteditable"), "true", "editable content");
    equal(liveParent.querySelector(".cm-activeLine") !== null, true, "editable active line");
    const next = ".example { color: blue; }";
    live.replace(0, live.getText().length, next);
    equal(live.getText(), next, "css replace");
    equal(calls, [next], "css onChange");
    const cssTokens = [...liveParent.querySelectorAll(".cm-line span[class]")].map((span) => span.textContent).join(" ");
    equal(cssTokens.includes("color"), true, "css token");
    live.destroy();
    equal(editorCount(liveParent), 0, "live destroyed");
  });

  await checks.run("document entry computes UTF-16-safe spans", () => {
    equal(computeMinimalContentChange("ab", "ab"), null, "equal text");
    equal(
      computeMinimalContentChange("a😀b", "a😃b"),
      { from: 1, to: 3, insert: "😃" },
      "surrogate pair widened",
    );
  });
}

/** Mounts editors that the Playwright driver types into with the real keyboard. */
export function keyboardTargets(): Record<string, Editor> {
  const list = createEditor({ parent: host("keyboard-list"), text: "- item" });
  const ordered = createEditor({ parent: host("keyboard-ordered"), text: "1. first" });
  const plain = createEditor({ parent: host("keyboard-plain"), text: "- item", markdown: false });
  const typing = createEditor({ parent: host("keyboard-typing"), text: "" });
  const nested = createEditor({ parent: host("keyboard-nested"), text: "- item\n  - child" });
  const navigation = createEditor({
    parent: host("keyboard-navigation"),
    text: "first line\nsecond line\nthird line",
  });
  const history = createEditor({ parent: host("keyboard-history"), text: "", markdown: false });
  const display = createEditor({ parent: host("display"), tokenClasses: true });
  return { list, ordered, plain, typing, nested, navigation, history, display };
}
