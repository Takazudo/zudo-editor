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
      window.modes = [[], []];
      window.changes = [];
      window.saves = [0, 0];
      window.events = [];
      window.panes = Array.from(document.querySelectorAll("section"), (parent, i) =>
        createEditor({
          parent,
          text: "# Draft\n[link](url)\n~~~typescript\nconst x = 123\n~~~\n" + "line\n".repeat(60),
          tools: editingTools(),
          tokenClasses: true,
          diagnostics: true,
          fontSize: "17px",
          fontFamily: "serif",
          vim: vimMode(
            () => saves[i]++,
            (mode) => modes[i].push(mode),
          ),
          onChange: (value) => changes.push(value),
          onPaste: (event) => {
            if (!event.clipboardData && window.fallback) return false;
            events.push("paste");
            return true;
          },
          onDrop: (event, offset) => {
            if (event.dataTransfer.files.length) return false;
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
    assert.deepEqual(await page.evaluate(() => modes), [["normal"], ["normal"]]);
    await page.evaluate(() => panes[0].focus());
    for (const [key, mode] of [
      ["i", "insert"],
      ["v", "visual"],
      ["V", "visual-line"],
      ["Control+v", "visual-block"],
      ["R", "replace"],
    ]) {
      await page.keyboard.press(key);
      assert.equal(await page.evaluate(() => modes[0].at(-1)), mode);
      await page.keyboard.press("Escape");
      assert.equal(await page.evaluate(() => modes[0].at(-1)), "normal");
    }
    await page.evaluate(() => {
      const e = panes[0];
      e.switchDocument("draft", e.getText());
      e.configure({ readOnly: true });
    });
    assert.deepEqual(await page.evaluate(() => modes[0].slice(-3)), [null, "normal", null]);
    await page.evaluate(() => panes[0].configure({ readOnly: false }));
    for (const i of [0, 1]) {
      await page.evaluate((i) => panes[i].focus(), i);
      await page.keyboard.type(i ? ":w" : ":write");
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
    await page.waitForFunction(
      () =>
        ["123", "const"].every((token) =>
          Array.from(document.querySelectorAll("section:first-child .cm-line span")).some(
            (el) =>
              el.textContent === token &&
              getComputedStyle(el).color !== getComputedStyle(document.querySelector(".cm-content")).color,
          ),
        ),
      null,
      { timeout: 4000 },
    );
    const lane = first.locator(".zudo-diagnostics");
    const widthBefore = await lane.evaluate((el) => el.offsetWidth);
    await page.evaluate(() => panes[0].setDiagnostics([]));
    assert.ok(widthBefore > 0);
    assert.equal(await lane.evaluate((el) => el.offsetWidth), widthBefore);
    await page.evaluate(() => panes[0].setDiagnostics([{ line: 2, message: "Review" }]));
    await page.keyboard.press("Shift+F10");
    await first.locator(".pending").click({ button: "right" });
    await content.evaluate((el) => {
      const rect = el.querySelector(".pending").getBoundingClientRect();
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true }));
      el.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          clientX: rect.x + 1,
          clientY: rect.y + 4,
          dataTransfer: new DataTransfer(),
        }),
      );
    });
    await first.locator(".cm-dropCursor").waitFor({ timeout: 2000 });
    await content.evaluate((el) => {
      const rect = el.querySelector(".pending").getBoundingClientRect();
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
    await first.locator(".cm-dropCursor").waitFor({ state: "detached", timeout: 2000 });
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
    await page.evaluate(() => {
      const editor = panes[0],
        text = editor.getText();
      editor.switchDocument("short", "short");
      editor.switchDocument("long", text, { scrollTop: 250, selection: { anchor: 55, head: 51 } });
    });
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))),
    );
    assert.equal(await first.locator(".cm-scroller").evaluate((el) => el.scrollTop), 250);
    assert.deepEqual(await page.evaluate(() => panes[0].getSelection()), { anchor: 55, head: 51 });
    await page.evaluate(() => panes[0].reveal(55, 2));
    await page.waitForFunction(() => document.querySelector(".cm-scroller").scrollTop > 0);
    await page.waitForFunction(() => document.querySelector(".cm-scroller").scrollTop > 300);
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
    const node = await content.elementHandle();
    await page.evaluate(() => {
      const e = panes[0];
      e.switchDocument("sample", "# Word\nWord", { selection: { anchor: 2, head: 6 } });
      e.focus();
    });
    assert.ok(await node.evaluate((el) => el.isConnected));
    await page.keyboard.press("Control+d");
    for (const dark of [false, true]) {
      await page.evaluate(
        (dark) => panes[0].configure({ dark, selectionForeground: dark ? "#ffee00" : "#662200" }),
        dark,
      );
      const colors = await content.evaluate((el) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT),
          colors = [];
        while (walker.nextNode())
          if (walker.currentNode.textContent === "Word")
            colors.push(getComputedStyle(walker.currentNode.parentElement).color);
        return colors;
      });
      assert.deepEqual(colors, Array(2).fill(dark ? "rgb(255, 238, 0)" : "rgb(102, 34, 0)"));
    }
    await page.evaluate(() => panes[0].applyExternal("new\n# Word\nWord"));
    assert.deepEqual(await first.locator(".zudo-selection").allTextContents(), ["Word", "Word"]);
    await page.evaluate(() => panes[0].setSelection({ anchor: 1, head: 1 }));
    assert.equal(await first.locator(".zudo-selection").count(), 0);
    assert.equal(await page.evaluate(() => panes[0].getText()), "new\n# Word\nWord");
    await page.evaluate(() => {
      const e = panes[0];
      e.configure({
        commands: [
          {
            key: "F2",
            run: () => {
              events.push("command");
              return true;
            },
          },
        ],
        vim: vimMode(
          () => saves[0]++,
          (m) => modes[0].push(m),
        ),
      });
      e.switchDocument("a", "abc");
      e.switchDocument("b", "abc");
      e.focus();
    });
    await page.keyboard.press("F2");
    await page.keyboard.type(":w");
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => events.filter((e) => e === "command").length), 1);
    assert.deepEqual(await page.evaluate(() => saves), [2, 1]);
    await page.evaluate(() => {
      panes[0].configure({ vim: null });
      window.fallback = true;
      window.fileDrop = () => {
        const el = document.querySelector(".cm-content"),
          rect = el.getBoundingClientRect();
        const transfer = new DataTransfer();
        transfer.items.add(new File(["old"], "sample.txt", { type: "text/plain" }));
        el.dispatchEvent(
          new DragEvent("drop", {
            bubbles: true,
            cancelable: true,
            clientX: rect.x + 5,
            clientY: rect.y + 7,
            dataTransfer: transfer,
          }),
        );
      };
      fileDrop();
    });
    await page.waitForFunction(() => panes[0].getText().includes("old"), null, { timeout: 2000 });
    await page.evaluate(() => {
      changes.length = 0;
      fileDrop();
      panes[0].switchDocument("fresh", "fresh");
      document
        .querySelector(".cm-content")
        .dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true }));
      const target = document.querySelector("textarea");
      target.value = "stale";
      panes[0].switchDocument("final", "final", { selection: { anchor: 0, head: 3 } });
    });
    // Allow native file reads and delayed clipboard capture to finish.
    await page.waitForTimeout(150);
    assert.deepEqual(await page.evaluate(() => [panes[0].getText(), changes]), ["final", []]);
    await page.evaluate(() => {
      document
        .querySelector(".cm-content")
        .dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true }));
      document.querySelector("textarea").value = "live";
    });
    await page.waitForFunction(() => panes[0].getText() === "liveal", null, { timeout: 2000 });
    assert.deepEqual(await page.evaluate(() => changes), ["liveal"]);
    await page.evaluate(() => panes.forEach((e) => e.destroy()));
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))),
    );
    assert.equal(await page.locator(".zudo-selection").count(), 0);
    assert.equal(await page.evaluate(() => modes[0].at(-1)), null);
    assert.equal(await page.evaluate(() => modes[1].at(-1)), null);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
