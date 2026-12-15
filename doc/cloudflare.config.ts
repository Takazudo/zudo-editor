import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./dist/_worker.js" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "zudo-editor-docs",
    entrypoint,
    compatibilityDate: "2024-12-01",
    compatibilityFlags: ["nodejs_compat"],
    // Cloudflare owns the custom domain. Omit routing so cf skips reconciliation.
    workersDev: false,
    previewUrls: false,
    env: { ASSETS: bindings.assets() },
    assets: { notFoundHandling: "404-page", runWorkerFirst: false },
  },
});
