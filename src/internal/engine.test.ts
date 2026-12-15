import { markdown } from "@codemirror/lang-markdown";
import { Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { computeMinimalContentChange } from "./document";
import { applySameDocument, listHangingIndent, markdownListIndent, mountView } from "./index";

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
});

function mount(text: string, onChange = vi.fn()) {
  const view = mountView(document.createElement("div"), text, [markdown(), markdownListIndent(), listHangingIndent()], onChange);
  views.push(view);
  return { view, onChange };
}

describe("mountView", () => {
  it("installs exactly one change listener, after the host stack", () => {
    const { view, onChange } = mount("a");
    view.dispatch({ selection: { anchor: 1 } });
    expect(onChange).not.toHaveBeenCalled();
    view.dispatch({ changes: { from: 1, insert: "b" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("ab");
    expect(view.state.facet(EditorView.updateListener)).toHaveLength(1);
  });
});

describe("applySameDocument", () => {
  it("normalizes CRLF before diffing and keeps a surrogate pair whole", () => {
    const { view, onChange } = mount("x😀y\nz");
    view.dispatch({ selection: { anchor: 6, head: 0 } });
    applySameDocument(view, "x😁y\r\nz", [Transaction.addToHistory.of(false)]);
    expect(view.state.doc.toString()).toBe("x😁y\nz");
    expect(view.state.selection.main.anchor).toBe(6);
    expect(view.state.selection.main.head).toBe(0);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("dispatches nothing for equal normalized text", () => {
    const { view, onChange } = mount("a\nb");
    applySameDocument(view, "a\r\nb", []);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("computeMinimalContentChange", () => {
  it("widens a boundary that would split a surrogate pair", () => {
    expect(computeMinimalContentChange("😀", "😁")).toEqual({ from: 0, to: 2, insert: "😁" });
    expect(computeMinimalContentChange("a", "a")).toBeNull();
  });
});
