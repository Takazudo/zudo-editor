import { render } from "preact";
import { act } from "preact/test-utils";
import { keyboardTargets, sharedAcceptance } from "../shared/acceptance";
import { Checks, editorCount, equal, host, publish } from "../shared/harness";
import { identityChecks } from "../shared/identity";
import { EditorPaneSlot, type EditorPaneSlotProps, mountedEditors } from "./editor-pane-slot";

function editorFor(pageId: string) {
  const editor = mountedEditors.get(pageId);
  if (!editor) throw new Error(`no mounted editor for ${pageId}`);
  return editor;
}

async function docCloudChecks(checks: Checks) {
  const saves: [string, string][] = [];
  const onAutosave = (pageId: string, body: string) => saves.push([pageId, body]);
  const container = host("doc-cloud-slot");
  const show = (props: Omit<EditorPaneSlotProps, "onAutosave">) =>
    act(() => render(<EditorPaneSlot {...props} onAutosave={onAutosave} />, container));

  await checks.run("doc cloud: hydration does not autosave", () => {
    show({ pageId: "page-a", body: "# Page A\r\n\r\n- one" });
    equal(editorFor("page-a").getText(), "# Page A\n\n- one", "hydrated body");
    equal(saves, [], "no autosave during hydration");
    equal(container.querySelector(".cm-content")?.getAttribute("contenteditable"), "true", "editable after hydration");
  });

  await checks.run("doc cloud: user edits autosave with the page identity", () => {
    const editor = editorFor("page-a");
    editor.setSelection({ anchor: editor.getText().length, head: editor.getText().length });
    editor.insert("\n- two");
    equal(saves, [["page-a", "# Page A\n\n- one\n- two"]], "one autosave");
  });

  await checks.run("doc cloud: a server refresh of the same page is suppressed and keeps undo", () => {
    show({ pageId: "page-a", body: "# Page A (renamed)\n\n- one\n- two" });
    const editor = editorFor("page-a");
    equal(editor.getText(), "# Page A (renamed)\n\n- one\n- two", "refreshed body");
    equal(saves.length, 1, "refresh did not autosave");
    equal(editor.undo(), true, "undo the local edit");
    equal(editor.getText(), "# Page A (renamed)\n\n- one", "refresh kept, local edit undone");
    equal(saves.at(-1), ["page-a", "# Page A (renamed)\n\n- one"], "undo autosaves");
  });

  await checks.run("doc cloud: switching pages destroys and remounts with isolated history", () => {
    const previous = editorFor("page-a");
    show({ pageId: "page-b", body: "# Page B" });
    equal(editorCount(container), 1, "one view");
    equal(mountedEditors.has("page-a"), false, "page-a unmounted");
    const editor = editorFor("page-b");
    equal(editor.getText(), "# Page B", "page-b body");
    equal(editor.undo(), false, "no history from page-a");
    const before = saves.length;
    previous.insert("stale");
    editor.setSelection({ anchor: 8, head: 8 });
    editor.insert("!");
    equal(saves.slice(before), [["page-b", "# Page B!"]], "only page-b autosaves");
  });

  await checks.run("doc cloud: remounting page-a starts from its body without old history", () => {
    show({ pageId: "page-a", body: "# Page A (renamed)\n\n- one" });
    const editor = editorFor("page-a");
    equal(editor.getText(), "# Page A (renamed)\n\n- one", "page-a body");
    equal(editor.undo(), false, "fresh history");
    equal(editor.redo(), false, "no redo history");
  });

  await checks.run("doc cloud: read-only pages and unmount", () => {
    show({ pageId: "page-a", body: "# Page A (renamed)\n\n- one", readOnly: true });
    const editor = editorFor("page-a");
    const before = saves.length;
    editor.insert("x");
    equal(editor.getText(), "# Page A (renamed)\n\n- one", "read-only text");
    show({ pageId: "page-a", body: "# Page A (server)\n\n- one", readOnly: true });
    equal(editor.getText(), "# Page A (server)\n\n- one", "read-only refresh");
    equal(saves.length, before, "no autosave while read-only");
    act(() => render(null, container));
    equal(editorCount(container), 0, "unmounted");
    equal(mountedEditors.size, 0, "registry empty");
  });

  await checks.run("doc cloud: two documents mounted side by side stay isolated", () => {
    const left = host("doc-cloud-left");
    const right = host("doc-cloud-right");
    act(() => {
      render(<EditorPaneSlot pageId="left" body="left body" onAutosave={onAutosave} />, left);
      render(<EditorPaneSlot pageId="right" body="right body" onAutosave={onAutosave} />, right);
    });
    const a = editorFor("left");
    const b = editorFor("right");
    a.setSelection({ anchor: 0, head: 0 });
    a.insert("L:");
    equal(b.getText(), "right body", "right untouched");
    equal(b.undo(), false, "right has no history");
    equal(a.undo(), true, "left undo");
    equal(a.getText(), "left body", "left restored");
    act(() => {
      render(null, left);
      render(null, right);
    });
    equal(editorCount(left) + editorCount(right), 0, "both unmounted");
  });
}

const checks = new Checks();
await sharedAcceptance(checks);
await identityChecks(checks);
await docCloudChecks(checks);
window.__ZE_KEYBOARD__ = keyboardTargets();
publish("doc-cloud", checks);
