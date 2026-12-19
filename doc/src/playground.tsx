import { Island } from "@takazudo/zfb";
import { ActivatePlayground } from "./activate-playground";
import { version } from "@takazudo/zudo-editor/package.json";

export function Playground({ locale }: { locale: string }) {
  const ja = locale === "ja";
  return <div class="playground">
    <div class="pg-row">
      <a href="https://www.npmjs.com/package/@takazudo/zudo-editor">@takazudo/zudo-editor v{version}</a>
      <span role="status">{ja ? "編集には JavaScript が必要です。" : "Enable JavaScript to edit."}</span>
    </div>
    <div class="pg-tools" hidden>
      <div class="pg-row">
        <label>{ja ? "サンプル" : "Sample"}
          <select>
            <option value="markdown">Markdown</option>
            <option value="plain">{ja ? "プレーンテキスト" : "Plain text"}</option>
            <option value="tsx">TSX</option>
            <option value="css">CSS</option>
          </select>
        </label>
        <button type="button" data-reset>{ja ? "リセット" : "Reset"}</button>
        <button type="button" data-copy>{ja ? "コピー" : "Copy text"}</button>
      </div>
      <div data-options>
        <div class="pg-row pg-actions">
          <button type="button" data-find>{ja ? "検索" : "Find"}</button>
          <button type="button" data-undo>{ja ? "取り消す" : "Undo"}</button>
          <button type="button" data-redo>{ja ? "やり直す" : "Redo"}</button>
          <label><input type="checkbox" name="vim" />Vim</label>
        </div>
        <div class="pg-row pg-settings">
          <label><input type="checkbox" name="wrap" checked />{ja ? "折り返し" : "Wrap lines"}</label>
          <label><input type="checkbox" name="lines" checked />{ja ? "行番号" : "Line numbers"}</label>
          <label><input type="checkbox" name="readonly" />{ja ? "読み取り専用" : "Read-only"}</label>
        </div>
        <div class="pg-tip" data-tip />
      </div>
    </div>
    <div class="pg-panes">
      <div data-pane hidden>
        <div class="pg-heading">
          {ja ? "エディター" : "Editor"}
          <span data-mode aria-live="polite" />
          <span data-save role="status" />
        </div>
        <div data-editor />
      </div>
      <div>
        <div class="pg-heading">{ja ? "現在のソース" : "Current source"}</div>
        <pre class="pg-source" tabindex={0}>{ja
          ? "# 月夜の散歩\n\n**持ち物**\n\n- 地図\n- 水筒\n- 小さなライト\n\n```js\nconst moon = \"満月\";\n```"
          : "# Moonlight walk\n\n**Pack list**\n\n- Map\n- Water bottle\n- Pocket torch\n\n```js\nconst moon = \"full\";\n```"}</pre>
      </div>
    </div>
    <div class="pg-example" hidden>
      <div class="pg-heading">{ja ? "実装例" : "Integration example"}</div>
      <div class="pg-snippet" tabindex={0} />
    </div>
    <Island when="load"><ActivatePlayground /></Island>
  </div>;
}
