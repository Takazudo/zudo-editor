import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

export async function checkPlayground(browser, baseURL) {
  const chunks = readdirSync("dist/assets").filter(file => file.endsWith(".js") &&
    readFileSync("dist/assets/" + file, "utf8").match(/cm-editor|vim-mode-change|cm-foldGutter/));
  assert(chunks.length);
  for (const locale of ["", "/ja"]) {
    const docs = locale + "/docs/";
    const route = docs + "playground/";
    const fallback = await browser.newPage({ baseURL, javaScriptEnabled: false });
    await fallback.goto(route);
    const initial = await fallback.locator(".pg-source").innerText();
    assert(initial.includes(locale ? "月夜の散歩\n" : "Moonlight walk\n"));
    assert.match(await fallback.locator(".playground").innerText(), /JavaScript/);
    assert(await fallback.locator(".pg-tools").isHidden());
    await fallback.close();

    const page = await browser.newPage({ baseURL, permissions: ["clipboard-read", "clipboard-write"] });
    page.setDefaultTimeout(8000);
    const errors = [];
    const scripts = new Set();
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    page.on("request", request => scripts.add(new URL(request.url()).pathname.split("/").pop()));
    await page.goto(docs + "reference/editor/");
    assert(!chunks.some(file => scripts.has(file)));
    await page.locator('[data-nav-category="playground"]:visible').first().click();
    const content = page.locator(".playground .cm-content");
    const source = page.locator(".pg-source");
    const current = () => source.textContent();
    const press = key => page.keyboard.press(key);
    await content.waitFor();
    assert(chunks.some(file => scripts.has(file)));
    await checkEditing(page, initial, locale);
    assert.equal(await current(), initial);
    const original = await content.elementHandle();
    await content.focus();
    await press("Control+Home");
    await press("Shift+ArrowRight");
    assert.equal(await page.evaluate(() => getSelection().toString()), "#");
    await page.keyboard.insertText("!");
    assert.equal(await current(), "!" + initial.slice(1));
    await press("Control+z");
    assert.equal(await current(), initial);
    await press("Control+Shift+z");
    assert.equal(await current(), "!" + initial.slice(1));

    const input = name => page.locator(`.playground input[name="${name}"]`);
    await input("lines").uncheck();
    assert.equal(await page.locator(".cm-lineNumbers").count(), 0);
    await input("readonly").check();
    await content.focus();
    await press("x");
    assert.equal(await current(), "!" + initial.slice(1));
    await input("readonly").uncheck();
    await content.focus();
    await press("Control+a");
    const raw = '<img src="/unsafe" onerror="alert(1)">  ' + "word  ".repeat(100) + "\nlast";
    await page.keyboard.insertText(raw);
    assert.equal(await current(), raw);
    assert.equal(await source.locator("img").count(), 0);
    assert(!scripts.has("unsafe"));
    const scroll = page.locator(".cm-scroller");
    const overflows = () => scroll.evaluate(el => el.scrollWidth > el.clientWidth + 1);
    assert(!await overflows());
    await input("wrap").uncheck();
    assert(await overflows());
    await page.locator(".playground button[data-copy]").click();
    await page.getByText(locale ? "コピーしました" : "Copied", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), raw);
    for (const colorScheme of ["dark", "light"]) {
      await page.emulateMedia({ colorScheme });
      await page.waitForFunction(dark => document.querySelector(".pg-snippet").textContent.includes("dark: " + dark),
        colorScheme === "dark");
      assert(await original.evaluate(node => node.isConnected));
      assert.equal(await current(), raw);
    }
    await page.locator("[data-reset]").click();
    assert.equal(await current(), initial);
    await content.focus();
    await press("Control+z");
    assert.equal(await current(), initial);
    for (const sample of ["plain", "tsx", "css"]) {
      await page.locator(".playground select").selectOption(sample);
      const before = await current();
      assert.notEqual(before, initial);
      await content.focus();
      await press("Control+End");
      await page.keyboard.insertText("abc");
      assert.equal(await current(), before + "abc");
      assert.equal(await page.locator("[data-options]").isVisible(), sample === "plain");
    }
    const previousHost = await page.locator("[data-editor]").elementHandle();
    await page.locator('[data-nav-category="guides"]:visible').first().click();
    await page.waitForURL(/docs\/guides\/?$/);
    await content.waitFor({ state: "detached" });
    await page.waitForFunction(host => host.childElementCount === 0, previousHost);
    await page.goBack();
    await content.waitFor();
    assert.equal(await current(), initial);
    assert.equal(await page.locator(".cm-editor").count(), 1);
    await content.focus();
    await press("Tab");
    assert(await source.evaluate(el => el === document.activeElement));
    for (const width of [1440, 390, 375, 1280, 623, 624]) {
      await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
      for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await page.evaluate(() => { window.scrollTo(0, 0); return document.fonts.ready; });
        await page.waitForFunction(mode => document.documentElement.dataset.theme === mode, colorScheme);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        await page.screenshot({ path: `screenshots/${locale ? "ja" : "en"}-playground-${width}-${colorScheme}.png` });
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
}

async function checkEditing(page, initial, locale) {
  const content = page.locator(".playground .cm-content");
  const current = () => page.locator(".pg-source").textContent();
  const vim = page.locator('[name="vim"]');
  const readOnly = page.locator('.playground [name="readonly"]');
  const mode = page.locator("[data-mode]");
  const press = key => page.keyboard.press(key);
  const pane = page.locator("[data-pane]");
  const checkRing = async () => {
    assert.deepEqual(await pane.evaluate(el => {
      const ring = getComputedStyle(el);
      return [ring.outlineStyle, ring.outlineWidth, ring.outlineOffset,
        ...[".cm-editor", ".cm-content"].map(sel => getComputedStyle(el.querySelector(sel)).outlineStyle)];
    }), ["solid", "2px", "2px", "none", "none"]);
  };

  await readOnly.focus();
  const size = await pane.boundingBox();
  await press("Tab");
  assert(await content.evaluate(el => el === document.activeElement));
  await checkRing();
  assert.equal((await pane.boundingBox()).height, size.height);
  await page.locator(".zudo-code-keyword").first().waitFor();
  await page.locator(".cm-foldGutter span:visible").first().click();
  await page.locator(".cm-foldPlaceholder").click();
  assert.equal(await current(), initial);
  await page.locator("[data-find]").click();
  const search = page.locator('.cm-search input[name="search"]');
  await search.pressSequentially("moon");
  await page.locator(".cm-searchMatch").first().waitFor();
  await press("Enter");
  await checkRing();
  await page.locator(".cm-searchMatch-selected").first().waitFor();
  await press("Escape");
  await content.focus();
  await press("Control+Home");
  await press("ArrowDown");
  await page.keyboard.type("<butt");
  await page.getByRole("option").filter({ hasText: "button" }).first().waitFor();
  await press("Escape");
  await page.locator("[data-reset]").click();

  const original = await content.elementHandle();
  await vim.check();
  assert.match(await mode.innerText(), /NORMAL/);
  await content.focus();
  await press("i");
  assert.match(await mode.innerText(), /INSERT/);
  await page.keyboard.type("test");
  await press("Escape");
  assert.match(await mode.innerText(), /NORMAL/);
  assert.equal(await current(), "test" + initial);
  await page.keyboard.type(":w");
  await press("Enter");
  assert.match(await page.locator("[data-save]").innerText(), locale ? /保存通知/ : /Save requested/);
  await press("u");
  assert.equal(await current(), initial);
  await readOnly.check();
  assert(await vim.isDisabled());
  assert.equal(await mode.textContent(), "");
  assert(await page.locator("[data-undo]").isDisabled());
  await readOnly.uncheck();
  assert.match(await mode.innerText(), /NORMAL/);
  await vim.uncheck();
  assert.equal(await mode.textContent(), "");
  assert(await original.evaluate(el => el.isConnected));
  await page.locator("[data-redo]").click();
  assert.equal(await current(), "test" + initial);
  await page.locator("[data-undo]").click();
  assert.equal(await current(), initial);

  const picker = page.locator(".playground select");
  await picker.selectOption("plain");
  await content.focus();
  await press("Control+End");
  await page.keyboard.type("(");
  assert((await current()).endsWith("()"));
  await vim.check();
  assert.match(await mode.innerText(), /NORMAL/);
  await picker.selectOption("css");
  assert.equal(await mode.textContent(), "");
  assert(await vim.isHidden());
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await page.locator(".cm-line").nth(4).click();
  await checkRing();
  await pane.evaluate(el => el.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: `screenshots/${locale ? "ja" : "en"}-focused-css.png` });
  await page.emulateMedia({ forcedColors: "active" });
  await checkRing();
  await page.emulateMedia({ forcedColors: "none", colorScheme: "light" });
  await picker.selectOption("markdown");
  await vim.uncheck();
}
