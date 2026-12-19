import { createEditor, type Editor } from "@takazudo/zudo-editor";
import { createCodeEditor, type CodeEditor } from "@takazudo/zudo-editor/code";

export function mount(root: HTMLElement, ja: boolean, signal: AbortSignal) {
  const find = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  const picker = root.querySelector("select")!;
  const parent = find("[data-editor]");
  const output = find(".pg-source");
  const snippet = find(".pg-snippet");
  const status = find('[role="status"]');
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

  function showExample() {
    const code = !("configure" in editor);
    const factory = code ? "createCodeEditor" : "createEditor";
    const options = code
      ? { language: picker.value, editable: true, label }
      : { markdown: picker.value === "markdown", markdownKeys: "continue-markup",
          ...settings(), contentAttributes: { "aria-label": label } };
    const lines = Object.entries(options).map(([key, value]) => `  ${key}: ${JSON.stringify(value)},`);
    snippet.textContent = `import { ${factory} } from "@takazudo/zudo-editor${code ? "/code" : ""}";

const editor = ${factory}({
  parent, text,
${lines.join("\n")}
  onChange: value => { output.textContent = value; }
});`;
  }

  function configure() {
    if ("configure" in editor) {
      editor.configure(settings());
      showExample();
    }
  }

  function onChange(text: string) {
    output.textContent = text;
    status.textContent = "";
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
          parent, text, markdown: language === "markdown", markdownKeys: "continue-markup",
          ...settings(), contentAttributes: { "aria-label": label }, onChange,
        });
    output.scrollTop = 0;
    showExample();
  }

  start();
  for (const selector of [".pg-tools", "[data-pane]", ".pg-example"]) find(selector).hidden = false;
  picker.addEventListener("change", start, { signal });
  find("[data-reset]").addEventListener("click", start, { signal });
  find("[data-options]").addEventListener("change", configure, { signal });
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
