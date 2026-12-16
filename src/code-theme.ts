// Low-precedence chrome and token colors for the code entry.
// Both extensions use Prec.low so a host extension wins on equal specificity.
import { Prec, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

/** CSS color strings. The default map passes `var(--sg-code-*)`. */
export interface CodeEditorTheme {
  fg: string;
  bg: string;
  cursor: string;
  selectionBg: string;
  gutterFg: string;
  gutterBg: string;
  activeLineBg: string;
  keyword: string;
  string: string;
  number: string;
  comment: string;
  function: string;
  property: string;
  type: string;
  tag: string;
  attribute: string;
}

const variable = (name: string): string => `var(--sg-code-${name})`;

export const sgCodeTheme: CodeEditorTheme = {
  fg: variable("fg"),
  bg: variable("bg"),
  cursor: variable("cursor"),
  selectionBg: variable("selection-bg"),
  gutterFg: variable("gutter-fg"),
  gutterBg: variable("gutter-bg"),
  activeLineBg: variable("active-line-bg"),
  keyword: variable("keyword"),
  string: variable("string"),
  number: variable("number"),
  comment: variable("comment"),
  function: variable("function"),
  property: variable("property"),
  type: variable("type"),
  tag: variable("tag"),
  attribute: variable("attribute"),
};

export function codeTheme(colors: CodeEditorTheme): Extension {
  const selectionBg = { backgroundColor: colors.selectionBg };
  const editorTheme = EditorView.theme({
    "&": {
      color: colors.fg,
      backgroundColor: colors.bg,
    },
    ".cm-content": {
      caretColor: colors.cursor,
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: colors.cursor,
    },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": selectionBg,
    ".cm-selectionBackground": selectionBg,
    ".cm-content ::selection": selectionBg,
    ".cm-gutters": {
      color: colors.gutterFg,
      backgroundColor: colors.gutterBg,
      border: "none",
    },
    ".cm-activeLine": {
      backgroundColor: colors.activeLineBg,
    },
    ".cm-activeLineGutter": {
      backgroundColor: colors.activeLineBg,
    },
  });
  const highlightStyle = HighlightStyle.define([
    { tag: t.keyword, color: colors.keyword },
    { tag: [t.string, t.special(t.string), t.regexp, t.escape], color: colors.string },
    { tag: [t.number, t.bool, t.null, t.atom, t.unit, t.color], color: colors.number },
    { tag: t.comment, color: colors.comment, fontStyle: "italic" },
    {
      tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName],
      color: colors.function,
    },
    { tag: [t.propertyName, t.definition(t.propertyName)], color: colors.property },
    { tag: [t.typeName, t.className, t.namespace], color: colors.type },
    { tag: t.tagName, color: colors.tag },
    { tag: t.attributeName, color: colors.attribute },
    { tag: t.invalid, color: colors.keyword },
  ]);
  return [Prec.low(editorTheme), Prec.low(syntaxHighlighting(highlightStyle))];
}
