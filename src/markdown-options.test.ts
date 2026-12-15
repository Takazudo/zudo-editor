// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { createEditor, markdownTokenClasses, type EditorOptions } from "./index";

const mounted: ReturnType<typeof createEditor>[] = [];

function mount(text: string, cursor: number, options: Omit<EditorOptions, "parent" | "text"> = {}) {
  const parent = document.body.appendChild(document.createElement("div"));
  const editor = createEditor({ parent, text, ...options });
  mounted.push(editor);
  editor.setSelection({ anchor: cursor, head: cursor });
  const content = parent.querySelector<HTMLElement>(".cm-content")!;
  /** Returns whether the editor consumed the key. */
  const key = (key: string, shiftKey = false) =>
    !content.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
  return { editor, content, key };
}

afterEach(() => {
  for (const editor of mounted.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

// Expected values are CodeMirror's insertNewlineContinueMarkup and
// deleteMarkupBackward results.
describe("continue-markup keyboard preset", () => {
  it.each([
    ["- ab", 3, "- a\n- b", 6],
    ["> q", 3, "> q\n> ", 6],
    ["> q\n> ", 6, "> q\n>\n> ", 8],
    ["1. a\n2. b", 4, "1. a\n2. \n3. b", 8],
    ["- [ ] t", 7, "- [ ] t\n- [ ] ", 14],
    ["- a\n- ", 6, "- a\n\n- ", 7],
  ])("Enter in %j at %i continues the markup", (text, cursor, expected, head) => {
    const { editor, key } = mount(text, cursor, { markdownKeys: "continue-markup" });
    expect(key("Enter")).toBe(true);
    expect(editor.getText()).toBe(expected);
    expect(editor.getSelection()).toEqual({ anchor: head, head });
    expect(editor.undo()).toBe(true);
    expect(editor.getText()).toBe(text);
  });

  it.each([
    ["> q\n> ", 6, "> q\n", 4],
    ["- a\n- ", 6, "- a\n  ", 6],
    ["- ", 2, "", 0],
  ])("Backspace in %j at %i removes markup", (text, cursor, expected, head) => {
    const { editor, key } = mount(text, cursor, { markdownKeys: "continue-markup" });
    expect(key("Backspace")).toBe(true);
    expect(editor.getText()).toBe(expected);
    expect(editor.getSelection()).toEqual({ anchor: head, head });
  });

  it("leaves Tab and Shift-Tab to the browser and respects read-only", () => {
    const { editor, key } = mount("  - a", 5, { markdownKeys: "continue-markup" });
    expect(key("Tab")).toBe(false);
    expect(key("Tab", true)).toBe(false);
    expect(editor.getText()).toBe("  - a");
    editor.configure({ readOnly: true });
    key("Enter");
    expect(editor.getText()).toBe("  - a");
  });
});

describe("default list-indent keyboard preset", () => {
  it("keeps its list keys and does not continue quotes or mid-line items", () => {
    const list = mount("- ab", 4);
    expect(list.key("Enter")).toBe(true);
    expect(list.editor.getText()).toBe("- ab\n- ");
    expect(list.key("Tab")).toBe(true);
    expect(list.editor.getText()).toBe("- ab\n  - ");
    expect(list.key("Tab", true)).toBe(true);
    expect(list.editor.getText()).toBe("- ab\n- ");
    const middle = mount("- ab", 3);
    middle.key("Enter");
    expect(middle.editor.getText()).not.toBe("- a\n- b");
    const quote = mount("> q", 3);
    quote.key("Enter");
    expect(quote.editor.getText()).not.toBe("> q\n> ");
    const marker = mount("- ", 2);
    marker.key("Backspace");
    expect(marker.editor.getText()).not.toBe("");
  });

  it("rejects unknown presets before mounting", () => {
    const parent = document.createElement("div");
    // @ts-expect-error Only the named presets are accepted.
    expect(() => createEditor({ parent, markdownKeys: "vim" })).toThrow(RangeError);
    expect(parent.childElementCount).toBe(0);
    // Plain text has no Markdown keyboard.
    // @ts-expect-error Only the named presets are accepted.
    createEditor({ parent, markdown: false, markdownKeys: "vim" }).destroy();
  });
});

describe("Markdown token classes", () => {
  const text = "## H\n**s** *e* [l](https://u.test) `c`\n> q *x*";

  function classesOf(content: HTMLElement, needle: string) {
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.textContent === needle) {
        const element = node.parentElement!;
        return element.classList.contains("cm-line") ? [] : [...element.classList].sort();
      }
    }
    throw new Error(`No text node ${needle}`);
  }

  it("adds no syntax classes by default", () => {
    const { content } = mount(text, 0);
    expect(content.querySelector('[class*="zudo-md-"]')).toBeNull();
  });

  it("tags each semantic Markdown construct with its stable class", () => {
    const { content, editor } = mount(text, 0, { tokenClasses: true });
    const c = markdownTokenClasses;
    expect(classesOf(content, "##")).toEqual([c.heading, c.mark].sort());
    expect(classesOf(content, " H")).toEqual([c.heading]);
    expect(classesOf(content, "s")).toEqual([c.strong]);
    expect(classesOf(content, "e")).toEqual([c.emphasis]);
    expect(classesOf(content, "l")).toEqual([c.linkText]);
    expect(classesOf(content, "https://u.test")).toEqual([c.linkText, c.url].sort());
    expect(classesOf(content, "c")).toEqual([c.code]);
    expect(classesOf(content, " q ")).toEqual([c.quote]);
    expect(classesOf(content, "x")).toEqual([c.emphasis, c.quote].sort());
    expect(classesOf(content, ">")).toEqual([c.mark, c.quote].sort());
    // Decorations never change the document text.
    expect(editor.getText()).toBe(text);
  });
});
