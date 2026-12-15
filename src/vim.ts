import { vim, getCM } from "@replit/codemirror-vim";
import { Prec } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";
import { register } from "./internal/index.js";
import type { VimMode } from "./index.js";

export function vimMode(onSave: () => void): VimMode {
  return register({} as VimMode, {
    extensions: Prec.highest([
      vim(),
      ViewPlugin.define((view) => {
        const cm = getCM(view);
        if (cm)
          cm.save = () => {
            if (!view.state.readOnly) onSave();
          };
        return {
          destroy() {
            if (cm) cm.save = undefined;
          },
        };
      }),
    ]),
  });
}
