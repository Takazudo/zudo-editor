import { sharedAcceptance, keyboardTargets } from "../shared/acceptance";
import { Checks, editorCount, equal, host, publish } from "../shared/harness";
import { identityChecks } from "../shared/identity";
import { createMarkdownSource } from "./markdown-source";

async function composerChecks(checks: Checks) {
  const changes: [string, string][] = [];
  const parent = host("composer-source");
  const source = createMarkdownSource({
    parent,
    identity: "page-a",
    value: "hello world",
    onValueChange: (identity, value) => changes.push([identity, value]),
  });
  const { editor } = source;

  await checks.run("composer: bold keeps a forward selection and undoes in one step", () => {
    editor.setSelection({ anchor: 6, head: 11 });
    source.format("bold");
    equal(editor.getText(), "hello **world**", "bold text");
    equal(editor.getSelection(), { anchor: 8, head: 13 }, "selection inside markers");
    equal(editor.undo(), true, "undo bold");
    equal(editor.getText(), "hello world", "after undo");
    equal(editor.undo(), false, "bold was a single undo step");
    equal(editor.redo(), true, "redo bold");
    editor.setSelection({ anchor: 8, head: 13 });
    source.format("bold");
    equal(editor.getText(), "hello world", "bold toggled off");
    equal(editor.getSelection(), { anchor: 6, head: 11 }, "selection restored");
  });

  await checks.run("composer: formatting keeps a reversed selection", () => {
    editor.setSelection({ anchor: 5, head: 0 });
    source.format("italic");
    equal(editor.getText(), "_hello_ world", "italic text");
    equal(editor.getSelection(), { anchor: 6, head: 1 }, "reversed selection");
  });

  await checks.run("composer: collapsed and Japanese selections", () => {
    source.setValue("今日は晴れ");
    editor.setSelection({ anchor: 3, head: 5 });
    source.format("code");
    equal(editor.getText(), "今日は`晴れ`", "inline code around Japanese");
    editor.setSelection({ anchor: 0, head: 0 });
    source.format("bold");
    equal(editor.getText(), "****今日は`晴れ`", "empty bold markers");
    equal(editor.getSelection(), { anchor: 2, head: 2 }, "cursor between markers");
  });

  await checks.run("composer: line formatting across a multi-line selection", () => {
    source.setValue("one\ntwo\nthree");
    editor.setSelection({ anchor: 1, head: 6 });
    source.format("bullet");
    equal(editor.getText(), "- one\n- two\nthree", "bullets on selected lines");
    source.format("bullet");
    equal(editor.getText(), "one\ntwo\nthree", "bullets removed");
    editor.setSelection({ anchor: 9, head: 9 });
    source.format("heading");
    equal(editor.getText(), "one\ntwo\n# three", "heading on the cursor line");
  });

  await checks.run("composer: external value updates neither echo nor drop local undo", () => {
    const before = changes.length;
    source.setValue("draft");
    equal(changes.length, before, "external update did not notify");
    editor.setSelection({ anchor: 5, head: 5 });
    editor.insert(" one");
    source.setValue("# draft one");
    equal(editor.undo(), true, "undo local insert");
    equal(editor.getText(), "# draft", "store update preserved");
    equal(changes.at(-1), ["page-a", "# draft"], "undo reported for the same identity");
  });

  await checks.run("composer: identity change isolates history and callbacks", () => {
    source.setIdentity("page-b", "second document");
    equal(source.identity, "page-b", "identity");
    equal(editorCount(parent), 1, "one view after identity change");
    equal(source.editor.undo(), false, "no history from page-a");
    const before = changes.length;
    source.editor.setSelection({ anchor: 0, head: 0 });
    source.editor.insert("> ");
    equal(changes.slice(before), [["page-b", "> second document"]], "changes report the new identity");
    source.destroy();
    equal(editorCount(parent), 0, "destroyed");
  });
}

const checks = new Checks();
await sharedAcceptance(checks);
await identityChecks(checks);
await composerChecks(checks);
window.__ZE_KEYBOARD__ = keyboardTargets();
const alternate = createMarkdownSource({
  parent: host("keyboard-markup"),
  identity: "alternate",
  value: "hello world",
  continueMarkup: true,
  onValueChange: () => {},
});
await checks.run("composer: formatting with markup continuation restores the explicit redo selection", () => {
  const editor = alternate.editor;
  editor.setSelection({ anchor: 11, head: 6 });
  editor.replace(6, 11, "**world**", { selection: { anchor: 13, head: 8 } });
  equal(editor.getSelection(), { anchor: 13, head: 8 }, "inside markers");
  equal(editor.undo(), true, "undo");
  equal(editor.getText(), "hello world", "original text");
  equal(editor.getSelection(), { anchor: 11, head: 6 }, "original range");
  equal(editor.redo(), true, "redo");
  equal(editor.getText(), "hello **world**", "formatted text");
  equal(editor.getSelection(), { anchor: 13, head: 8 }, "redo range");
  equal(document.querySelector("#keyboard-markup .zudo-md-strong:not(.zudo-md-mark)")?.textContent, "world", "strong token");
});
alternate.setIdentity("keyboard", "- ab");
window.__ZE_KEYBOARD__.markup = alternate.editor;
const next = document.createElement("button");
next.id = "after-markup";
next.textContent = "Next";
document.querySelector("#app")!.append(next);
publish("composer", checks);
