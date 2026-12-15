import {
  ViewPlugin,
  Decoration,
  type DecorationSet,
  EditorView,
  type ViewUpdate,
} from "@codemirror/view";
import { RangeSetBuilder, countColumn } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";

/**
 * Match markdown list item prefixes:
 * - Unordered: "- ", "* ", "+ " (with optional leading whitespace)
 * - Ordered: "1. ", "10. " (with optional leading whitespace)
 * - Checkboxes: "- [ ] ", "- [x] " (with optional leading whitespace)
 *
 * Captures the full prefix up to (and including) the space after the marker/checkbox.
 */
export const listPrefixRe = /^([ \t]*)([-*+]|\d+\.)( {1,4}\[[ xX]\])? {1,4}/;

/**
 * Extract the list item prefix from a line of text.
 * Returns the matched prefix string, or null if the line is not a list item.
 */
export function getListPrefix(text: string): string | null {
  const m = listPrefixRe.exec(text);
  return m ? m[0] : null;
}

/**
 * Get the column width of the full list item prefix, including leading
 * whitespace. For example, "  - item" has a prefix of "  - " which is
 * 4 columns.
 *
 * This is used for hanging indent so that soft-wrapped continuation lines
 * align with the content after the marker. The full prefix width is needed
 * because CodeMirror does not automatically indent wrapped portions of a
 * line — they start at the left edge of the line element.
 *
 * Returns 0 if the line is not a list item.
 */
export function getMarkerWidth(text: string, tabSize: number): number {
  const m = listPrefixRe.exec(text);
  if (!m) return 0;
  return countColumn(m[0], tabSize);
}

/**
 * Minimum length (in characters) for a whitespace-delimited token on a list
 * line to be wrapped in a `break-all` span.
 *
 * On WebKit, `overflow-wrap: anywhere` only breaks a long token as a last
 * resort: given a list line like `- <long-url>`, it prefers the space after the
 * marker, orphaning the bullet on its own visual row and pushing the whole URL
 * below. `word-break: break-all` on the offending token makes intra-token
 * breaks a first-class wrap opportunity, so the token fills the marker's line
 * instead. Applying it to a token short enough not to wrap is a visual no-op,
 * so a generous threshold (URLs/paths/IDs reach it; ordinary words almost never
 * do) is safe and keeps surrounding prose word-wrapped.
 */
export const BREAK_TOKEN_MIN_LEN = 24;

const breakTokenMark = Decoration.mark({ class: "cm-break-token" });

/** A `[from, to)` offset pair (into the source `text`) for one long token. */
export interface BreakTokenRange {
  from: number;
  to: number;
}

/**
 * Find whitespace-delimited tokens in `text`, starting at `prefixLen`, that
 * are at least `BREAK_TOKEN_MIN_LEN` characters long — the ones
 * `addBreakTokenMarks` wraps in a `.cm-break-token` mark. Pure and
 * DOM-free so the classification (which token gets marked) is unit-testable
 * without a real CodeMirror view.
 */
export function findBreakTokens(text: string, prefixLen: number): BreakTokenRange[] {
  const tokenRe = /\S+/g;
  tokenRe.lastIndex = prefixLen;
  const ranges: BreakTokenRange[] = [];
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(text)) !== null) {
    if (m[0].length < BREAK_TOKEN_MIN_LEN) continue;
    ranges.push({ from: m.index, to: m.index + m[0].length });
  }
  return ranges;
}

/**
 * Wrap each long unbreakable token after the list marker in a `break-all` mark
 * so WebKit fills the marker's line instead of orphaning the bullet.
 */
function addBreakTokenMarks(
  builder: RangeSetBuilder<Decoration>,
  line: { from: number; text: string },
  prefixLen: number,
): void {
  for (const { from, to } of findBreakTokens(line.text, prefixLen)) {
    builder.add(line.from + from, line.from + to, breakTokenMark);
  }
}

function buildDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const tree = syntaxTree(view.state);
  const seen = new Set<number>();
  const charWidth = view.defaultCharacterWidth;

  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        if (node.name !== "ListItem") return;

        const line = view.state.doc.lineAt(node.from);
        if (seen.has(line.from)) return;
        seen.add(line.from);

        const prefix = listPrefixRe.exec(line.text);
        if (!prefix) return;
        const cols = countColumn(prefix[0], view.state.tabSize);
        if (cols <= 0) return;

        // Use measured pixel width instead of `ch` units for cross-browser
        // consistency. WebKit can misalign `ch`-based text-indent + margin-left.
        const px = Math.round(cols * charWidth * 100) / 100;
        builder.add(
          line.from,
          line.from,
          Decoration.line({
            attributes: {
              class: "cm-list-hanging-indent",
              style: `--cm-hang: ${px}px`,
            },
          }),
        );

        // Mark decorations start after the line decoration's line.from point and
        // within the line, so the RangeSetBuilder stays sorted.
        addBreakTokenMarks(builder, line, prefix[0].length);
      },
    });
  }

  return builder.finish();
}

const listHangingIndentPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.geometryChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
  },
);

const listHangingIndentTheme = EditorView.baseTheme({
  ".cm-list-hanging-indent": {
    // Use margin-left (not padding-left) to avoid overriding the editor
    // theme's .cm-line padding-left which provides horizontal padding.
    // --cm-hang is set as a pixel value per-line by the plugin.
    marginLeft: "var(--cm-hang)",
    textIndent: "calc(var(--cm-hang) * -1)",
  },
  // on macOS WKWebView, the negative `text-indent` above is not
  // recomputed when a list line ends in a long unbreakable token (e.g. a pasted
  // URL) with no trailing break opportunity: the whole line stays shifted right
  // by --cm-hang until the user types a trailing space. A trailing zero-width
  // space gives WebKit a permanent break opportunity at line end, mirroring that
  // manual workaround. Zero width → no visual/measurement impact on correct
  // lines (verified delta=0 on Chromium + WebKit). The `\200B` is U+200B ZWSP.
  ".cm-list-hanging-indent::after": {
    content: '"\\200B"',
  },
  // WebKit's `overflow-wrap: anywhere` breaks at the space after
  // the marker before it will break a long token, so a list line that is just
  // `- <long-url>` leaves the bullet alone on its row with the URL pushed below.
  // `break-all` on the token makes intra-token breaks a first-class wrap point,
  // so the URL fills the marker's line and only then wraps. Scoped to the token
  // (a mark decoration), surrounding prose stays word-wrapped.
  ".cm-break-token": {
    wordBreak: "break-all",
  },
});

/**
 * CodeMirror extension that applies hanging indent to markdown list item lines.
 *
 * When a list item's text soft-wraps, continuation lines align with the content
 * after the list marker (e.g., "- " or "1. "), matching Obsidian-like behavior.
 *
 * Uses the Lezer syntax tree to identify ListItem nodes, then regex to measure
 * the prefix width. A CSS custom property `--cm-hang` is set on each line (in
 * pixels, derived from `view.defaultCharacterWidth`) to drive the hanging
 * indent via `text-indent` + `margin-left`. Pixel values avoid cross-browser
 * inconsistencies with `ch` units (notably WebKit/Tauri misalignment).
 *
 * Long unbreakable tokens (URLs, paths) after the marker are additionally
 * wrapped in a `break-all` mark decoration so WebKit fills the marker's line
 * instead of orphaning the bullet on its own row.
 */
export function listHangingIndent(): import("@codemirror/state").Extension {
  return [listHangingIndentPlugin, listHangingIndentTheme];
}
