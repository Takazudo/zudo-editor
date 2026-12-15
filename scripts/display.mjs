import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export async function markupChecks(page, results) {
  const check = async (name, expected) => {
    const actual = await page.evaluate(() => window.__ZE_KEYBOARD__.markup.getText());
    results.push({ name, ok: actual === expected, detail: actual });
  };
  await page.click("#keyboard-markup .cm-content");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await check("mid-list Enter", "- a\n- b");
  await page.evaluate(() => {
    const editor = window.__ZE_KEYBOARD__.markup;
    editor.applyExternal("> q");
    editor.setSelection({ anchor: 3, head: 3 });
  });
  await page.keyboard.press("Enter");
  await check("quote Enter", "> q\n> ");
  await page.keyboard.press("Backspace");
  await check("quote Backspace", "> q\n");
  await page.keyboard.press("Tab");
  results.push({ name: "Tab advances focus", ok: await page.evaluate(() => document.activeElement.id === "after-markup") });
}

export async function displayChecks(page, screenshot, results) {
  const directory = dirname(screenshot);
  await page.addStyleTag({ content: `
    #app > :not(#display) { display: none }
    #display .cm-editor { height: 220px }
    #display .zudo-md-heading { font-weight: bold }
    #display .zudo-md-strong { text-decoration: underline }
  ` });
  const panel = page.locator("#display");
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 720 });
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      for (const populated of [false, true]) {
        const id = [width, colorScheme, populated ? "content" : "empty"].join("-");
        await page.evaluate(({ colorScheme, populated }) => {
          const editor = window.__ZE_KEYBOARD__.display;
          editor.configure({ dark: colorScheme === "dark", lineNumbers: true });
          editor.applyExternal(populated ? "# Notes\n\n- **Review** " + "wrapped content ".repeat(30) + "\n- item".repeat(30) : "");
          editor.setSelection({ anchor: populated ? 7 : 0, head: 0 });
          editor.focus();
          document.querySelector("#display .cm-scroller").scrollTop = 0;
        }, { colorScheme, populated });
        await page.waitForFunction(() => document.querySelector("#display .cm-scroller").scrollTop === 0);
        await panel.screenshot({ path: join(directory, id + ".png"), animations: "disabled", caret: "hide" });
        const state = await panel.evaluate((root) => {
          const editor = window.__ZE_KEYBOARD__.display;
          const view = root.querySelector(".cm-editor");
          const scroller = root.querySelector(".cm-scroller");
          const lines = [...root.querySelectorAll(".cm-line")];
          const { color, backgroundColor } = getComputedStyle(view);
          const geometry = lines.map(line => {
            const { x, y, width, height } = line.getBoundingClientRect();
            return { x, y, width, height };
          });
          const dom = lines.map(line => line.innerHTML);
          const tokens = !!root.querySelector(".zudo-md-strong");
          scroller.scrollTop = 120;
          return { dom, geometry, color, backgroundColor, tokens, selection: editor.getSelection(),
            focus: editor.hasFocus(), scroll: scroller.scrollTop, empty: editor.getText() === "" };
        });
        await writeFile(join(directory, id + ".json"), JSON.stringify(state, null, 2));
        const ok = state.focus && state.selection.head === 0 && state.selection.anchor === (populated ? 7 : 0)
          && state.empty !== populated && state.tokens === populated
          && (state.backgroundColor === "rgb(32, 33, 36)") === (colorScheme === "dark")
          && (populated ? state.scroll > 0 && state.geometry[2]?.height > state.geometry[0].height : state.scroll === 0);
        results.push({ name: id, ok, detail: ok ? undefined : JSON.stringify(state) });
      }
    }
  }
  const cleared = await page.evaluate(() => {
    for (const editor of Object.values(window.__ZE_KEYBOARD__)) editor.destroy();
    return !document.querySelector(".cm-editor");
  });
  results.push({ name: "complete teardown", ok: cleared });
}
