import { vim, getCM } from "@replit/codemirror-vim";
import { Prec } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";
import { register } from "./internal/index.js";
import type { VimMode } from "./index.js";

export type VimStatus = "normal" | "insert" | "replace" | "visual" | "visual-line" | "visual-block";
export function vimMode(onSave: () => void, onStatus?: (status: VimStatus | null) => void): VimMode {
  return register({} as VimMode, {
    extensions: Prec.highest([
      vim(),
      ViewPlugin.define((view) => {
        const cm = getCM(view);
        if (!cm) return {};
        let active = true;
        let current: VimStatus = "normal";
        function changed({ mode, subMode }: { mode: VimStatus; subMode?: string }) {
          const next =
            mode !== "visual"
              ? mode
              : subMode === "linewise"
                ? "visual-line"
                : subMode === "blockwise"
                  ? "visual-block"
                  : "visual";
          if (active && current !== next) onStatus?.((current = next));
        }
        cm.save = () => {
          if (active && !view.state.readOnly) onSave();
        };
        cm.on("vim-mode-change", changed);
        onStatus?.(current);
        return {
          destroy() {
            active = false;
            cm.off("vim-mode-change", changed);
            cm.save = undefined;
            onStatus?.(null);
          },
        };
      }),
    ]),
  });
}
