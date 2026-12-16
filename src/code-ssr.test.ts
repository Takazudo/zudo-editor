// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("code entry module evaluation", () => {
  it("loads without a DOM", async () => {
    for (const file of ["src/code.ts", "src/code-theme.ts"]) {
      expect(readFileSync(file, "utf8")).not.toMatch(/\bdocument\b/);
    }
    expect("document" in globalThis).toBe(false);
    const loaded = await import("./code.js");
    expect(typeof loaded.createCodeEditor).toBe("function");
    expect(loaded.sgCodeTheme.keyword).toBe("var(--sg-code-keyword)");
  });
});
