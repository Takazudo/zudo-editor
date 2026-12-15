import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.env.PREVIEW_URL ?? "http://127.0.0.1:4321";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ baseURL, permissions: ["clipboard-read", "clipboard-write"] });
  page.setDefaultTimeout(6000);
  const failures = [];
  page.on("response", response => {
    if (response.status() >= 400) failures.push(response.url());
  });
  page.on("pageerror", error => failures.push(error.message));
  for (const locale of ["", "/ja"]) {
    for (const path of ["/", "/docs/getting-started/", "/docs/reference/editor/"]) {
      await page.goto(locale + path);
      await page.locator("h1").first().waitFor();
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 820 });
        for (const colorScheme of ["light", "dark"]) {
          await page.emulateMedia({ colorScheme });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(300);
          const metrics = await page.evaluate(() => {
            const logo = document.querySelector("[data-header-logo]");
            const icon = logo.querySelector("[data-header-brand-icon]");
            return {
              width: document.documentElement.scrollWidth,
              icon: [icon.clientWidth, icon.clientHeight],
              clipped: logo.scrollWidth > logo.clientWidth,
              background: getComputedStyle(document.body).backgroundColor,
              foreground: getComputedStyle(logo).color,
              missing: [...document.images].filter(img => !img.naturalWidth).map(img => img.src),
            };
          });
          console.log(locale + path, width, colorScheme, metrics);
          assert.equal(metrics.width, width);
          assert.equal(metrics.clipped, false);
          assert(metrics.icon[0] > 0 && metrics.icon[0] === metrics.icon[1]);
          assert.deepEqual(metrics.missing, []);
          const route = (locale + path).split("/").filter(Boolean).join("-") || "home";
          await page.screenshot({ path: `screenshots/${route}-${width}-${colorScheme}.png` });
        }
      }
    }
  }
  await page.goto("/");
  await page.keyboard.press("Tab");
  assert(await page.locator(":focus-visible").count());
  await page.locator('a[href="/docs/getting-started"]:visible').first().click();
  await page.waitForURL(/getting-started/);
  await page.locator('a[href*="first-editor"]:visible').first().click();
  await page.waitForURL(/first-editor/);
  await page.locator("pre").first().hover();
  await page.getByLabel("Copy code", { exact: true }).first().click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /createEditor/);
  await page.goto("/docs/reference/editor/");
  await page.locator('a[href="#editoroptions"]:visible').last().click();
  await page.waitForURL(/#editoroptions$/);
  await page.locator('[aria-label^="Appearance"]:visible').first().click();
  await page.locator("dialog[open]").getByText("Light", { exact: true }).first().click();
  await page.keyboard.press("Escape");
  await page.locator('[aria-label="Appearance: Light"]:visible').first().waitFor();
  await page.locator("[data-language-toggle]:visible").first().click();
  await page.locator('a[href^="/ja/docs/reference/editor"]:visible').first().click();
  await page.waitForURL(/\/ja\/docs\/reference\/editor/);
  await page.goto("/");
  await page.locator("[data-open-search]:visible").first().click();
  const input = page.locator("[data-search-input]:visible").first();
  await input.fill("applyExternal");
  await page.locator("[data-search-results]:visible a").first().waitFor();
  await input.fill("zxq987654321notfound");
  await page.locator("[data-search-results]:visible a").first().waitFor({ state: "detached" });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 375, height: 820 });
  await page.goto("/docs/reference/editor/");
  const menu = page.getByRole("button", { name: "Open sidebar" });
  await menu.click();
  await page.locator('a[href*="/reference/document"]:visible').first().click();
  await page.waitForURL(/reference\/document/);
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
