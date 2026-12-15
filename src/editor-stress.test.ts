// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { createEditor, type Editor } from "./index";

const live = new Set<Editor>();

afterEach(() => {
  for (const editor of live) editor.destroy();
  live.clear();
  document.body.replaceChildren();
});

function pane(parent: HTMLElement, text: string) {
  const messages: string[] = [];
  const editor = createEditor({ parent, text, onChange: value => messages.push(value) });
  live.add(editor);
  return { editor, messages };
}

function close(editor: Editor) {
  editor.destroy();
  editor.destroy();
  live.delete(editor);
}

function sequence(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
}

it("isolates 104 editor lifetimes across reused split hosts", () => {
  const next = sequence(8315);
  const parents = Array.from({ length: 2 }, () => document.body.appendChild(document.createElement("div")));
  for (let doc = 0; doc < 52; doc++) {
    const before = "# 文書 " + doc + "\n";
    const after = "\n本文 " + next();
    const initial = before + "選択" + after;
    const panes = parents.map(parent => pane(parent, initial));
    const retired: Array<() => void> = [];
    for (const index of [0, 1]) {
      const { editor, messages } = panes[index]!;
      const inserted = (next() % 3 === 0 ? "😄" : "続き") + next();
      const prefix = "> " + next() + "\n";
      const local = before + inserted + after;
      const start = before.length;
      const reverse = (next() & 2) !== 0;
      const anchor = start + (reverse ? 2 : 0);
      const head = start + (reverse ? 0 : 2);
      const cursor = start + inserted.length;
      expect(editor.undo()).toBe(false);
      expect(editor.getText()).toBe(initial);
      editor.setSelection({ anchor, head });
      editor.configure({ dark: !!(next() & 2), lineNumbers: !!(next() & 4), wrap: !!(next() & 8) });
      expect(editor.getSelection()).toEqual({ anchor, head });
      editor.insert(inserted);
      expect(editor.getText()).toBe(local);
      expect(editor.getSelection()).toEqual({ anchor: cursor, head: cursor });
      editor.configure({ readOnly: true });
      editor.replace(0, 1, "blocked");
      editor.applyExternal((prefix + local).replaceAll("\n", "\r\n"));
      expect(editor.undo()).toBe(false);
      expect(editor.getText()).toBe(prefix + local);
      const mapped = { anchor: cursor + prefix.length, head: cursor + prefix.length };
      expect(editor.getSelection()).toEqual(mapped);
      editor.configure({ readOnly: false });
      expect(editor.undo()).toBe(true);
      expect(editor.getText()).toBe(prefix + initial);
      expect(editor.getSelection()).toEqual({ anchor: anchor + prefix.length, head: head + prefix.length });
      expect(editor.redo()).toBe(true);
      // CodeMirror replays the original directed selection over the replacement.
      const left = start + prefix.length;
      expect(editor.getSelection()).toEqual(reverse
        ? { anchor: mapped.anchor, head: left }
        : { anchor: left, head: mapped.head });
      expect(messages).toEqual([local, prefix + initial, prefix + local]);
      retired.push(() => {
        editor.insert("stale");
        editor.applyExternal("stale");
        expect(editor.undo()).toBe(false);
        expect(messages).toHaveLength(3);
        expect(editor.getText()).toBe(prefix + local);
      });
    }
    expect(document.querySelectorAll(".cm-editor")).toHaveLength(2);
    for (const { editor } of panes) close(editor);
    for (const check of retired) check();
    expect(document.querySelectorAll(".cm-editor")).toHaveLength(0);
  }
});

it("matches a string and directed selection model over 1200 seeded split-pane operations", () => {
  const next = sequence(0x8315);
  // Keep both endpoints inside the document to avoid boundary affinity assumptions.
  const panes = ["左", "右"].map(title => {
    const text = "[" + title + "]";
    const parent = document.body.appendChild(document.createElement("div"));
    const session = pane(parent, text);
    session.editor.setSelection({ anchor: 1, head: 1 });
    return { ...session, text, anchor: 1, head: 1, changes: 0, readOnly: false };
  });
  for (let step = 0; step < 1200; step++) {
    const active = panes[next() >>> 31]!;
    const { editor, text, anchor, head } = active;
    const value = String.fromCharCode(0x3041 + (next() % 80));
    switch ((next() >>> 8) % 6) {
      case 0:
        active.anchor = 1 + next() % (text.length - 1);
        active.head = 1 + next() % (text.length - 1);
        editor.setSelection({ anchor: active.anchor, head: active.head });
        break;
      case 1:
        editor.insert(value);
        if (!active.readOnly) {
          const start = Math.min(anchor, head);
          active.text = text.slice(0, start) + value + text.slice(Math.max(anchor, head));
          active.anchor = start + 1;
          active.head = active.anchor;
          active.changes++;
          expect(active.messages.at(-1)).toBe(active.text);
        }
        break;
      case 2:
        editor.replace(text.length, text.length, value);
        if (!active.readOnly) {
          active.text += value;
          active.changes++;
          expect(active.messages.at(-1)).toBe(active.text);
        }
        break;
      case 3: {
        // Distinct first characters make the prepended span unambiguous.
        const prefix = text.startsWith("甲") ? "乙" : "甲";
        editor.applyExternal(prefix + "\r\n" + text);
        active.text = prefix + "\n" + text;
        active.anchor += 2;
        active.head += 2;
        break;
      }
      case 4:
        active.readOnly = !active.readOnly;
        editor.configure({ readOnly: active.readOnly, dark: !!(next() & 32) });
        break;
      case 5:
        editor.applyExternal(text.replaceAll("\n", "\r\n"));
        break;
    }
    for (const model of panes) {
      expect(model.editor.getText(), "document at step " + step).toBe(model.text);
      expect(model.editor.getSelection(), "selection at step " + step).toEqual({
        anchor: model.anchor, head: model.head,
      });
      expect(model.messages).toHaveLength(model.changes);
    }
  }
});

// Profile synchronous updates on demand without making machine speed a gate.
it("profiles repeated external Markdown snapshots", () => {
  const body = "## 見出し\n\n- [ ] [リンク](https://example.org/) **編集**\n\n".repeat(5000);
  const parent = document.body.appendChild(document.createElement("div"));
  const { editor, messages } = pane(parent, body);
  const start = performance.now();
  for (let i = 0; i < 100; i++) editor.applyExternal(body + i);
  if (process.env.ZUDO_EDITOR_PROFILE === "1") {
    console.info("External Markdown updates", { codeUnits: body.length, count: 100, elapsedMs: performance.now() - start });
  }
  expect(editor.getText()).toBe(body + 99);
  expect(messages).toEqual([]);
  close(editor);
});
