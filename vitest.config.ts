import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.ts", "scripts/**/*.test.mjs"],
    exclude: ["scripts/agent-workflows/contract.test.mjs"],
  },
});
