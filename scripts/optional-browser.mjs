// Test the packed entry points with the frozen development peer versions.
import { strict as assert } from "node:assert";
import { mkdir, rename, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { build } from "vite";
import { extractTarball, packageDirectory } from "./pack-lib.mjs";

export async function optionalBrowser(tarball, root) {
  const modules = join(root, "node_modules");
  await mkdir(join(modules, "@takazudo"), { recursive: true });
  await rename(await extractTarball(tarball, root), join(modules, "@takazudo/zudo-editor"));
  for (const scope of ["@codemirror", "@replit"])
    await symlink(join(packageDirectory, "node_modules", scope), join(modules, scope), "dir");
  const entry = join(root, "index.js");
  await writeFile(
    entry,
    `
 import {createEditor} from "@takazudo/zudo-editor";
 import {editingTools} from "@takazudo/zudo-editor/editing";
 import {vimMode} from "@takazudo/zudo-editor/vim";
 Object.assign(window,{createEditor,editingTools,vimMode});
 `,
  );
  const result = await build({
    root,
    configFile: false,
    logLevel: "error",
    build: { write: false, lib: { entry, name: "Test", formats: ["iife"] } },
  });
  const browser = await chromium.launch({ executablePath: process.env.ZUDO_EDITOR_CHROMIUM || undefined });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.setContent(
      "<style>.cm-editor{height:220px}.pending{background:#8888}.zudo-md-heading{font-weight:bold}</style><section></section><section></section>",
    );
    await page.addScriptTag({ content: result[0].output[0].code });
    await page.evaluate(() => {
      window.saves = [0, 0];
      window.events = [];
      window.panes = Array.from(document.querySelectorAll("section"), (parent, i) =>
        createEditor({
          parent,
          text: "# Draft\n[link](url)\n~~~js\nconst x = 1\n~~~\n" + "line\n".repeat(60),
          tools: editingTools(),
          tokenClasses: true,
          diagnostics: true,
          fontSize: "17px",
          fontFamily: "serif",
          vim: vimMode(() => saves[i]++),
          onPaste: () => {
            events.push("paste");
            return true;
          },
          onDrop: (_, offset) => {
            events.push(offset);
            return true;
          },
          onContextMenu: (e) => {
            events.push(e.type);
            return true;
          },
        }),
      );
    });
    for (const i of [0, 1]) {
      await page.evaluate((i) => panes[i].focus(), i);
      await page.keyboard.type(":w");
      await page.keyboard.press("Enter");
      assert.deepEqual(await page.evaluate(() => saves), [1, i]);
    }
    await page.evaluate(() => {
      const e = panes[0];
      e.configure({ vim: null });
      e.focus();
      e.setDiagnostics([{ line: 2, message: "Review" }]);
      e.trackRange({ from: 2, to: 7 }, "pending");
    });
    const first = page.locator("section").first();
    const content = first.locator(".cm-content");
    await page.keyboard.press("Shift+F10");
    await first.locator(".pending").click({ button: "right" });
    await content.evaluate((el) => {
      const rect = el.querySelector(".pending").getBoundingClientRect();
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true }));
      el.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          clientX: rect.x + 1,
          clientY: rect.y + 4,
          dataTransfer: new DataTransfer(),
        }),
      );
    });
    assert.deepEqual(await page.evaluate(() => events), ["keydown", "contextmenu", "paste", 2]);
    for (const width of [375, 1280])
      for (const dark of [false, true]) {
        await page.setViewportSize({ width, height: 720 });
        await page.evaluate((dark) => panes.forEach((e) => e.configure({ dark, lineNumbers: true })), dark);
        await first.locator('[title="Review"]').waitFor();
        assert.equal(await content.evaluate((el) => getComputedStyle(el).fontSize), "17px");
        assert.equal(await first.locator(".pending").innerText(), "Draft");
        await page.screenshot({ path: join(root, width + "-" + dark + ".png") });
      }
    await page.evaluate(() => panes[0].reveal(55, 2));
    await page.waitForFunction(() => document.querySelector(".cm-scroller").scrollTop > 0);
    const top = await first.locator(".cm-scroller").evaluate((el) => el.scrollTop);
    await page.evaluate(() => panes[0].configure({ wrap: false, dark: false }));
    assert.equal(await first.locator(".cm-scroller").evaluate((el) => el.scrollTop), top);
    assert.equal(await page.evaluate(() => panes[0].find()), true);
    await first.locator(".cm-search input").first().waitFor();
    await page.keyboard.press("Escape");
    await page.evaluate(() => {
      panes[0].switchDocument("next", "");
      panes[0].focus();
    });
    await page.keyboard.press("(");
    assert.equal(await page.evaluate(() => panes[0].getText()), "()");
    await page.evaluate(() => panes.forEach((e) => e.destroy()));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
