import { EditorView, keymap } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import { indentUnit } from "@codemirror/language";
import { listPrefixRe } from "./list-hanging-indent.js";

// Regex to match list markers at start of line (with leading whitespace)
// Groups: [fullMatch, indent, marker, checkbox?]
export const listMarkerRe = /^(\s*)([-*+]|\d+\.)\s(\[[ xX]\]\s)?/;

/**
 * Parse a line and return the next list marker to insert, or null if not a list line.
 */
export function getNextListMarker(lineText: string): { prefix: string; isEmpty: boolean } | null {
  const match = lineText.match(listMarkerRe);
  if (!match) return null;

  const [fullMatch, indent, marker, checkbox] = match as [string, string, string, string?];
  const textAfterMarker = lineText.slice(fullMatch.length);
  const isEmpty = textAfterMarker.trim() === "";

  // Build next marker
  let nextMarker = marker;
  if (/^\d+\./.test(marker)) {
    const num = parseInt(marker, 10);
    nextMarker = `${num + 1}.`;
  }

  const nextCheckbox = checkbox ? "[ ] " : "";
  const prefix = `${indent}${nextMarker} ${nextCheckbox}`;

  return { prefix, isEmpty };
}

function handleEnterInList(view: EditorView): boolean {
  const { state } = view;
  if (state.readOnly) return false;
  const { from, to } = state.selection.main;

  // Only handle single cursor (no selection range)
  if (from !== to) return false;

  const line = state.doc.lineAt(from);

  // Only trigger when cursor is at the end of the line
  if (from !== line.to) return false;

  const result = getNextListMarker(line.text);
  if (!result) return false;

  // Empty list item — remove the marker line to exit the list
  if (result.isEmpty) {
    view.dispatch({
      changes: { from: line.from, to: line.to, insert: "" },
    });
    return true;
  }

  // Insert new line with continued marker
  const newLine = `\n${result.prefix}`;
  const newAnchor = from + newLine.length;
  view.dispatch({
    changes: { from, to: from, insert: newLine },
    selection: { anchor: newAnchor },
    scrollIntoView: true,
  });

  return true;
}

/**
 * Calculate how many leading characters to remove for one level of dedent.
 */
export function calcDedentSize(lineText: string, indentStr: string): number {
  if (indentStr === "\t") {
    return lineText.startsWith("\t") ? 1 : 0;
  }
  let count = 0;
  for (let i = 0; i < indentStr.length && i < lineText.length; i++) {
    if (lineText[i] === " ") count++;
    else break;
  }
  return count;
}

export function handleTabInList(view: EditorView): boolean {
  const { state } = view;
  if (state.readOnly) return false;
  const unit = state.facet(indentUnit);

  const mainFromLine = state.doc.lineAt(state.selection.main.from);
  if (!listPrefixRe.test(mainFromLine.text)) return false;

  const changes: { from: number; insert: string }[] = [];
  const seen = new Set<number>();

  for (const range of state.selection.ranges) {
    const fromLine = state.doc.lineAt(range.from);
    const toLine = state.doc.lineAt(range.to);
    const lastLineNum =
      range.to > range.from && range.to === toLine.from ? toLine.number - 1 : toLine.number;

    for (let lineNum = fromLine.number; lineNum <= lastLineNum; lineNum++) {
      if (seen.has(lineNum)) continue;
      seen.add(lineNum);
      const line = state.doc.line(lineNum);
      changes.push({ from: line.from, insert: unit });
    }
  }

  view.dispatch({ changes });
  return true;
}

export function handleShiftTabInList(view: EditorView): boolean {
  const { state } = view;
  if (state.readOnly) return false;
  const unit = state.facet(indentUnit);

  const mainFromLine = state.doc.lineAt(state.selection.main.from);
  if (!listPrefixRe.test(mainFromLine.text)) return false;

  const changes: { from: number; to: number }[] = [];
  const seen = new Set<number>();

  for (const range of state.selection.ranges) {
    const fromLine = state.doc.lineAt(range.from);
    const toLine = state.doc.lineAt(range.to);
    const lastLineNum =
      range.to > range.from && range.to === toLine.from ? toLine.number - 1 : toLine.number;

    for (let lineNum = fromLine.number; lineNum <= lastLineNum; lineNum++) {
      if (seen.has(lineNum)) continue;
      seen.add(lineNum);
      const line = state.doc.line(lineNum);
      const removeCount = calcDedentSize(line.text, unit);
      if (removeCount > 0) {
        changes.push({ from: line.from, to: line.from + removeCount });
      }
    }
  }

  if (changes.length > 0) {
    view.dispatch({ changes });
  }

  return true;
}

export function markdownListIndent(): Extension {
  return keymap.of([
    { key: "Enter", run: handleEnterInList },
    { key: "Tab", run: handleTabInList },
    { key: "Shift-Tab", run: handleShiftTabInList },
  ]);
}
