// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { createEditor, type ContentAttributes } from "./index";

it("replaces only host attributes in place without editing or losing history", () => {
  const parent = document.body.appendChild(document.createElement("div"));
  const onChange = vi.fn();
  const initial: ContentAttributes = {
    "aria-labelledby": "body-label",
    "aria-required": "true",
    "aria-multiline": "true",
    "aria-invalid": "true",
    "aria-describedby": "error",
    autocorrect: "off",
    autocomplete: "off",
    autocapitalize: "off",
    spellcheck: "true",
    writingsuggestions: "false",
  };
  const editor = createEditor({ parent, onChange, contentAttributes: initial });
  try {
    const content = parent.querySelector<HTMLElement>('[role="textbox"]')!;
    for (const [name, value] of Object.entries(initial)) {
      expect(content.getAttribute(name)).toBe(value);
    }
    editor.focus();
    editor.insert("Body");
    const selection = { anchor: 4, head: 1 };
    editor.setSelection(selection);
    const scroller = parent.querySelector(".cm-scroller")!;
    scroller.scrollTop = 20;
    editor.configure({ contentAttributes: { "aria-label": "Body" } });
    expect(document.activeElement).toBe(content);
    expect(scroller.scrollTop).toBe(20);
    expect(editor.getSelection()).toEqual(selection);
    expect(editor.getText()).toBe("Body");
    for (const name of ["aria-invalid", "aria-describedby", "aria-labelledby", "aria-required"]) {
      expect(content.hasAttribute(name)).toBe(false);
    }
    expect(content.getAttribute("spellcheck")).toBe("false");
    editor.configure({ readOnly: true });
    expect(content.getAttribute("aria-label")).toBe("Body");
    editor.configure({
      contentAttributes: {
        "aria-required": "true",
        // @ts-expect-error Only approved content attributes are accepted.
        role: "button",
        contenteditable: "true",
        "aria-readonly": "false",
        onclick: "alert()",
      },
    });
    expect(content.getAttribute("role")).toBe("textbox");
    expect(content.getAttribute("contenteditable")).toBe("false");
    expect(content.getAttribute("aria-readonly")).toBe("true");
    expect(content.hasAttribute("onclick")).toBe(false);
    expect(content.getAttribute("aria-required")).toBe("true");
    editor.configure({ readOnly: false, contentAttributes: {} });
    expect(content.hasAttribute("aria-required")).toBe(false);
    expect(onChange.mock.calls).toEqual([["Body"]]);
    expect(editor.undo()).toBe(true);
    expect(editor.getText()).toBe("");
    editor.destroy();
    editor.configure({ contentAttributes: initial });
    expect(content.hasAttribute("aria-invalid")).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(2);
  } finally {
    editor.destroy();
    parent.remove();
  }
});
