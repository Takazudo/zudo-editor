import { afterEach, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import {
  completionStatus,
  currentCompletions,
  pickedCompletion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { createEditor, type Editor, type EditingTools } from "../index";
import { editingTools } from "../editing";
import { register, resolve } from "./index";

let editor: Editor;
afterEach(() => {
  editor?.destroy();
  vi.useRealTimers();
  document.body.replaceChildren();
});

function delayed() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const calls: { context: CompletionContext; finish: (result: CompletionResult) => void }[] = [];
  const source = (context: CompletionContext) =>
    new Promise<CompletionResult>((finish) => calls.push({ context, finish }));
  const base = resolve(editingTools());
  const tools = register({} as EditingTools, {
    ...base,
    extensions: [base.extensions, EditorState.languageData.of(() => [{ autocomplete: source }])],
  });
  const parent = document.body.appendChild(document.createElement("div"));
  const onChange = vi.fn();
  editor = createEditor({ parent, tools, markdown: false, onChange });
  async function start() {
    parent
      .querySelector('[contenteditable="true"]')!
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: " ", ctrlKey: true, bubbles: true, cancelable: true }),
      );
    await vi.advanceTimersByTimeAsync(60);
    return calls.at(-1)!;
  }
  return { start, onChange, calls };
}

it.each(["permission", "document", "destroy", "dismissed"])(
  "aborts a pending query on %s and discards late results",
  async (transition) => {
    const { start, onChange, calls } = delayed();
    const old = await start();
    const view = old.context.view!;
    expect(completionStatus(view.state)).toBe("pending");
    if (transition === "dismissed") {
      view.contentDOM.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
      expect(completionStatus(view.state)).toBeNull();
      editor.switchDocument("next", "");
    } else if (transition === "permission") {
      editor.configure({ readOnly: true });
      editor.configure({ readOnly: false });
    } else if (transition === "document") editor.switchDocument("other", "");
    else editor.destroy();
    expect(old.context.aborted).toBe(true);
    if (transition !== "destroy") await start();
    old.finish({ from: 0, options: [{ label: "previous" }] });
    await vi.advanceTimersByTimeAsync(100);
    expect(currentCompletions(view.state)).toEqual([]);
    if (transition !== "destroy") {
      expect(calls).toHaveLength(2);
      calls[1]!.finish({ from: 0, options: [{ label: "fresh" }] });
      await vi.advanceTimersByTimeAsync(100);
      expect(currentCompletions(view.state).map((option) => option.label)).toEqual(["fresh"]);
    }
    expect(onChange).not.toHaveBeenCalled();
  },
);

it("limits write checks to completion transactions and current picks", async () => {
  const { start, onChange } = delayed();
  const query = await start();
  const view = query.context.view!;
  const option = { label: "draft" };
  query.finish({ from: 0, options: [option] });
  await vi.advanceTimersByTimeAsync(100);
  expect(completionStatus(view.state)).toBe("active");
  editor.configure({ readOnly: true });
  expect(completionStatus(view.state)).toBeNull();
  const changes = { from: 0, insert: "draft" };
  expect(view.state.update({ changes, userEvent: "input.complete" }).docChanged).toBe(false);
  expect(view.state.update({ changes, annotations: pickedCompletion.of(option) }).docChanged).toBe(false);
  editor.applyExternal("new");
  editor.setSelection({ anchor: 0, head: 2 });
  expect(editor.getText()).toBe("new");
  expect(editor.getSelection()).toEqual({ anchor: 0, head: 2 });
  editor.configure({ readOnly: false });
  expect(view.state.update({ changes, annotations: pickedCompletion.of(option) }).docChanged).toBe(false);
  expect(onChange).not.toHaveBeenCalled();
});
