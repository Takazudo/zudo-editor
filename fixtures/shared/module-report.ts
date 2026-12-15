// Vite plugin that records every module in the production bundle, so the driver can
// prove that exactly one copy of each CodeMirror package was bundled.
import type { Plugin } from "vite";

export function moduleReport(): Plugin {
  return {
    name: "zudo-editor-module-report",
    generateBundle(_options, bundle) {
      const ids = new Set<string>();
      for (const output of Object.values(bundle)) {
        if (output.type === "chunk") for (const id of output.moduleIds) ids.add(id);
      }
      this.emitFile({ type: "asset", fileName: "module-report.json", source: JSON.stringify([...ids].sort(), null, 2) });
    },
  };
}
