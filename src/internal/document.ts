/**
 * minimal-content-change.ts
 *
 * Compute the smallest single-span replacement that turns one document string
 * into another, for dispatching to CodeMirror as `{ from, to, insert }`.
 *
 * Use normalized strings for both arguments. The comparison runs on raw
 * UTF-16 code units, but CodeMirror normalizes STRING inserts through
 * `EditorState.toText` (default split `/\r\n?|\n/`). A caller dispatching
 * the result to CM MUST diff against the normalized form the document will
 * actually store — `view.state.toText(content).toString()` — never the raw
 * incoming string; a raw diff can emit a span whose insert ends in a lone
 * "\r" that CM expands into an extra line break on apply.
 *
 * The prefix/suffix trim runs on UTF-16 code units; a boundary that would
 * land between the halves of a surrogate pair is widened outward so the pair
 * always travels as a unit (splitting one would corrupt the astral character
 * on either side of the replacement).
 */

/** A single-span replacement, shape-compatible with CodeMirror's ChangeSpec. */
export interface MinimalContentChange {
  from: number;
  to: number;
  insert: string;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * Returns the minimal replacement turning `oldText` into `newText`, or `null`
 * when the strings are identical (no dispatch needed).
 *
 * Positions are UTF-16 code-unit offsets into `oldText` — the coordinate
 * space CodeMirror expects for a change against the current document.
 */
export function computeMinimalContentChange(
  oldText: string,
  newText: string,
): MinimalContentChange | null {
  if (oldText === newText) return null;

  const oldLen = oldText.length;
  const newLen = newText.length;
  const maxTrim = Math.min(oldLen, newLen);

  let prefix = 0;
  while (prefix < maxTrim && oldText.charCodeAt(prefix) === newText.charCodeAt(prefix)) {
    prefix++;
  }
  // The strings are identical in [0, prefix), so checking oldText alone
  // covers both: if the last shared unit is a high surrogate, the boundary
  // would split a pair — widen the span to include it.
  if (prefix > 0 && isHighSurrogate(oldText.charCodeAt(prefix - 1))) {
    prefix--;
  }

  // Cap the suffix so it never overlaps the claimed prefix (e.g. "aa" →
  // "aaaa" would otherwise count the same units twice).
  const maxSuffix = maxTrim - prefix;
  let suffix = 0;
  while (
    suffix < maxSuffix &&
    oldText.charCodeAt(oldLen - 1 - suffix) === newText.charCodeAt(newLen - 1 - suffix)
  ) {
    suffix++;
  }
  // Mirror of the prefix widening: if the first shared unit of the suffix is
  // a low surrogate, the boundary would split a pair — push it into the span.
  if (suffix > 0 && isLowSurrogate(oldText.charCodeAt(oldLen - suffix))) {
    suffix--;
  }

  return {
    from: prefix,
    to: oldLen - suffix,
    insert: newText.slice(prefix, newLen - suffix),
  };
}
