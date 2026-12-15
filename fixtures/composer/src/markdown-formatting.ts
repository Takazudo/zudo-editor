// Selection-sensitive Markdown formatting over the public editor API. Each command is
// one replacement, so it is one undo step, and it keeps the selection's direction.
import type { Editor, Selection } from "@takazudo/zudo-editor";

function ordered({ anchor, head }: Selection) {
  return { from: Math.min(anchor, head), to: Math.max(anchor, head), reversed: head < anchor };
}

function select(editor: Editor, from: number, to: number, reversed: boolean) {
  editor.setSelection(reversed ? { anchor: to, head: from } : { anchor: from, head: to });
}

export function toggleWrap(editor: Editor, marker: string): void {
  const text = editor.getText();
  const { from, to, reversed } = ordered(editor.getSelection());
  const size = marker.length;
  const wrapped = text.slice(from - size, from) === marker && text.slice(to, to + size) === marker;
  if (wrapped) {
    editor.replace(from - size, to + size, text.slice(from, to));
    select(editor, from - size, to - size, reversed);
  } else {
    editor.replace(from, to, `${marker}${text.slice(from, to)}${marker}`);
    select(editor, from + size, to + size, reversed);
  }
}

function lineRange(text: string, from: number, to: number) {
  const start = text.lastIndexOf("\n", from - 1) + 1;
  const newline = text.indexOf("\n", to);
  return { start, end: newline === -1 ? text.length : newline };
}

export function toggleLinePrefix(editor: Editor, prefix: string): void {
  const text = editor.getText();
  const { from, to, reversed } = ordered(editor.getSelection());
  const { start, end } = lineRange(text, from, to);
  const lines = text.slice(start, end).split("\n");
  const remove = lines.every((line) => line.startsWith(prefix));
  const next = lines.map((line) => (remove ? line.slice(prefix.length) : `${prefix}${line}`)).join("\n");
  editor.replace(start, end, next);
  const delta = (remove ? -prefix.length : prefix.length);
  const lastDelta = delta * lines.length;
  select(editor, Math.max(start, from + delta), Math.max(start, to + lastDelta), reversed);
}
