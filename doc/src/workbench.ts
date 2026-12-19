import { createEditor, type Editor } from "@takazudo/zudo-editor";
import { editingTools } from "@takazudo/zudo-editor/editing";
import { vimMode } from "@takazudo/zudo-editor/vim";
import { createCodeEditor, type CodeEditor } from "@takazudo/zudo-editor/code";

export function mount(root: HTMLElement, ja: boolean, signal: AbortSignal) {
  const find = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  const picker = root.querySelector("select")!;
  const parent = find("[data-editor]");
  const output = find(".pg-source");
  const snippet = find(".pg-snippet");
  const status = find('.pg-row [role="status"]');
  const mode = find("[data-mode]");
  const save = find("[data-save]");
  const toggle = root.querySelector<HTMLInputElement>('[name="vim"]')!;
  const vim = vimMode(
    () => { save.textContent = ja ? "保存通知のみ" : "Save requested · no file"; },
    value => { mode.textContent = value ? "Vim · " + value.toUpperCase() : ""; },
  );
  const label = ja ? "エディター" : "Editor";
  const samples: Record<string, string> = {
    markdown: output.textContent!,
    plain: ja ? "観察メモ\n\n19:30  東の空に月が昇る。\n20:15  橋の上で星を探す。"
      : "Field notes\n\n19:30  Moonrise in the east.\n20:15  Look for stars from the bridge.",
    tsx: `export function Moon() {
  return (
    <p className="moon">
      ${ja ? "今夜は満月です。" : "Full moon tonight."}
    </p>
  );
}`,
    css: `/* ${ja ? "月明かり" : "Moonlight"} */
.moon {
  color: #fff4cc;
  background: #182038;
  padding: 1rem;
}`,
  };
  let editor: Editor | CodeEditor;
  const checked = (name: string) => root.querySelector<HTMLInputElement>(`[name="${name}"]`)!.checked;
  function settings() {
    return {
      fontFamily: "var(--font-mono)",
      wrap: checked("wrap"),
      lineNumbers: checked("lines"),
      readOnly: checked("readonly"),
      dark: document.documentElement.dataset.theme === "dark",
    };
  }

  function textOptions() {
    return {
      markdown: picker.value === "markdown",
      markdownKeys: "continue-markup" as const,
      tokenClasses: true,
      ...settings(),
      contentAttributes: { "aria-label": label },
    };
  }

  function updateControls() {
    const readOnly = checked("readonly");
    toggle.disabled = readOnly;
    for (const action of ["undo", "redo"]) {
      root.querySelector<HTMLButtonElement>(`[data-${action}]`)!.disabled = readOnly;
    }
    find("[data-tip]").textContent = readOnly
      ? (ja ? "読み取り専用でも検索できます。Vim は一時停止中です。" : "Find still works in read-only mode. Vim is suspended.")
      : toggle.checked
        ? (ja ? "i で入力、Esc でノーマルモードへ。:w と Enter で保存通知を試せます。"
          : "Press i to insert, Esc for normal mode, then :w and Enter to try the save callback.")
        : picker.value === "markdown"
          ? (ja ? "見出しの横の矢印で折りたたみます。空行で <butt と入力すると補完候補が出ます。"
            : "Fold the heading with its gutter arrow. Type <butt on a blank line for completions.")
          : (ja ? "検索で「空」を探すか、行末で ( を入力して自動補完を試せます。"
            : "Find “Moonrise” or type ( at the end of a line to pair brackets.");
  }

  function showExample() {
    const code = !("configure" in editor);
    const factory = code ? "createCodeEditor" : "createEditor";
    const options = code
      ? { language: picker.value, editable: true, label }
      : textOptions();
    const lines = Object.entries(options).map(([key, value]) => `  ${key}: ${JSON.stringify(value)},`);
    const imports = [`import { ${factory} } from "@takazudo/zudo-editor${code ? "/code" : ""}";`];
    if (!code) {
      updateControls();
      imports.push('import { editingTools } from "@takazudo/zudo-editor/editing";');
      lines.push("  tools: editingTools(),");
      if (toggle.checked) {
        imports.push('import { vimMode } from "@takazudo/zudo-editor/vim";');
        lines.push("  vim: vimMode(onSave, onStatus),");
      }
    }
    snippet.textContent = `${imports.join("\n")}

const editor = ${factory}({
  parent, text,
${lines.join("\n")}
  onChange: value => { output.textContent = value; }
});`;
  }

  function configure() {
    if ("configure" in editor) {
      editor.configure({ ...settings(), vim: toggle.checked ? vim : null });
      showExample();
    }
  }

  function onChange(text: string) {
    output.textContent = text;
    status.textContent = "";
    save.textContent = "";
  }

  function start() {
    editor?.destroy();
    const language = picker.value;
    const text = samples[language];
    onChange(text);
    const code = language === "tsx" || language === "css";
    find("[data-options]").hidden = code;
    editor = code
      ? createCodeEditor({ parent, text, language, editable: true, label, onChange })
      : createEditor({
          parent, text, ...textOptions(), onChange,
          tools: editingTools(), vim: toggle.checked ? vim : null,
        });
    output.scrollTop = 0;
    showExample();
  }

  start();
  for (const selector of [".pg-tools", "[data-pane]", ".pg-example"]) find(selector).hidden = false;
  picker.addEventListener("change", start, { signal });
  find("[data-reset]").addEventListener("click", start, { signal });
  find("[data-options]").addEventListener("change", configure, { signal });
  toggle.addEventListener("change", () => { save.textContent = ""; }, { signal });
  for (const action of ["find", "undo", "redo"] as const) {
    find(`[data-${action}]`).addEventListener("click", () => {
      if (!("configure" in editor)) return;
      editor[action]();
      if (action === "find") parent.scrollIntoView({ block: "nearest" });
      else editor.focus();
    }, { signal });
  }
  find("[data-copy]").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(editor.getText());
      status.textContent = ja ? "コピーしました" : "Copied";
    } catch {
      status.textContent = ja ? "ソースを選択してコピーしてください" : "Select the source to copy manually";
    }
  }, { signal });
  const observer = new MutationObserver(configure);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  signal.addEventListener("abort", () => {
    observer.disconnect();
    editor.destroy();
  }, { once: true });
}
