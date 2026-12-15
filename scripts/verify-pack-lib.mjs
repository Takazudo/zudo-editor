import { displayChecks, markupChecks } from "./display.mjs";
// Pure, injectable pieces of verify-pack: argument parsing, the requested
// consumer x browser matrix, resource-safe browser runs and the keyboard checks.
// Nothing here packs, installs or launches anything unless the caller passes it in,
// so scripts/verify-pack-lib.test.mjs exercises every failure path with fakes.
import { statSync } from "node:fs";
import { resolve } from "node:path";

export const KNOWN_CONSUMERS = ["composer", "doc-cloud"];
export const KNOWN_BROWSERS = ["chromium", "webkit"];
export const DEFAULT_BROWSERS = ["chromium"];

export const USAGE = [
  "Usage: node scripts/verify-pack.mjs [--out <directory>] [--only <consumers>] [--browser <browsers>] [--tarball <file>]",
  `  --only     comma-separated consumers: ${KNOWN_CONSUMERS.join(", ")} (default: all)`,
  `  --browser  comma-separated browsers: ${KNOWN_BROWSERS.join(", ")} (default: ${DEFAULT_BROWSERS.join(",")})`,
  "  --tarball  verify this existing archive (inspected, not rebuilt) instead of packing a new one",
  "  --out      parent directory for the work directory (default: the system temporary directory)",
  "Set ZUDO_EDITOR_CHROMIUM or ZUDO_EDITOR_WEBKIT to a browser executable to override Playwright's.",
].join("\n");

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "UsageError";
  }
}

function parseList(flag, raw, known) {
  if (raw.trim() === "") throw new UsageError(`${flag} needs a non-empty value`);
  const names = raw.split(",").map((name) => name.trim());
  if (names.some((name) => name === "")) throw new UsageError(`${flag} has an empty entry in ${JSON.stringify(raw)}`);
  const unknown = names.filter((name) => !known.includes(name));
  if (unknown.length) throw new UsageError(`${flag} has unknown value(s) ${unknown.join(", ")}; expected ${known.join(", ")}`);
  const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
  if (duplicates.length) throw new UsageError(`${flag} repeats ${[...new Set(duplicates)].join(", ")}`);
  return names;
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Parses argv strictly. Throws UsageError before any work can start. */
export function parseArguments(argv, { fileExists = isFile, platform = process.platform } = {}) {
  const values = new Map();
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (flag === "--help" || flag === "-h") return { help: true };
    if (!["--out", "--only", "--browser", "--tarball"].includes(flag)) {
      throw new UsageError(flag.startsWith("-") ? `unknown option ${flag}` : `unexpected argument ${JSON.stringify(flag)}`);
    }
    if (values.has(flag)) throw new UsageError(`${flag} given more than once`);
    const value = argv[index + 1];
    if (value === undefined || (value.startsWith("--") && value.length > 2)) throw new UsageError(`${flag} needs a value`);
    values.set(flag, value);
    index++;
  }
  const out = values.get("--out");
  if (out !== undefined && out.trim() === "") throw new UsageError("--out needs a non-empty value");
  let tarball;
  if (values.has("--tarball")) {
    const raw = values.get("--tarball");
    if (raw.trim() === "") throw new UsageError("--tarball needs a non-empty value");
    tarball = resolve(raw);
    if (!fileExists(tarball)) throw new UsageError(`--tarball ${tarball} is not an existing file`);
  }
  const consumers = values.has("--only") ? parseList("--only", values.get("--only"), KNOWN_CONSUMERS) : [...KNOWN_CONSUMERS];
  const browsers = values.has("--browser") ? parseList("--browser", values.get("--browser"), KNOWN_BROWSERS) : [...DEFAULT_BROWSERS];
  if (consumers.length === 0) throw new UsageError("no consumer selected");
  if (browsers.length === 0) throw new UsageError("no browser selected");
  if (browsers.includes("webkit") && platform !== "darwin") {
    throw new UsageError(`--browser webkit: WebKit acceptance runs on the owner's Mac only (this platform is ${platform})`);
  }
  return { help: false, out, consumers, browsers, tarball };
}

const key = (consumer, browser) => `${consumer} x ${browser}`;

/** The explicit requested matrix. Success is derived from it, never from loop completion. */
export function createMatrix(consumers, browsers) {
  if (!consumers.length || !browsers.length) throw new Error("the requested matrix is empty");
  const requested = consumers.flatMap((consumer) => browsers.map((browser) => ({ consumer, browser })));
  const outcomes = new Map();
  const problems = [];
  return {
    requested,
    record(consumer, browser, outcome) {
      const id = key(consumer, browser);
      if (!requested.some((entry) => key(entry.consumer, entry.browser) === id)) problems.push(`${id} ran but was not requested`);
      else if (outcomes.has(id)) problems.push(`${id} was recorded more than once`);
      else outcomes.set(id, { consumer, browser, ...outcome });
    },
    entries() {
      return requested.map(({ consumer, browser }) => outcomes.get(key(consumer, browser)) ?? { consumer, browser, status: "missing" });
    },
    assess() {
      const failures = [...problems];
      for (const entry of this.entries()) {
        const id = key(entry.consumer, entry.browser);
        if (entry.status === "missing") failures.push(`${id} never executed`);
        else if (entry.status === "skipped") failures.push(`${id} was skipped: ${entry.reason ?? "no reason recorded"}`);
        else if (entry.status !== "passed") failures.push(`${id} ${entry.status}: ${entry.reason ?? "no reason recorded"}`);
      }
      return { ok: failures.length === 0, failures, entries: this.entries().map(({ consumer, browser, status, reason, passed, total }) => ({ consumer, browser, status, reason, passed, total })) };
    },
  };
}

/**
 * Runs every requested entry. `prepare(consumer)` installs, typechecks and builds once per
 * consumer and returns `{ ready, reason, failedSteps }`; `runEntry(consumer, browser, prepared)`
 * runs one browser and returns `{ ok, reason, passed, total }` or throws.
 */
export async function executeMatrix({ matrix, consumers, browsers, prepare, runEntry }) {
  for (const consumer of consumers) {
    let prepared;
    try {
      prepared = await prepare(consumer);
    } catch (error) {
      prepared = { ready: false, reason: `preparation threw: ${error.message}`, failedSteps: [] };
    }
    for (const browser of browsers) {
      if (!prepared.ready) {
        matrix.record(consumer, browser, { status: "skipped", reason: prepared.reason ?? "consumer preparation failed" });
        continue;
      }
      try {
        const run = await runEntry(consumer, browser, prepared);
        const reasons = [];
        if (prepared.failedSteps?.length) reasons.push(`consumer step(s) failed: ${prepared.failedSteps.join("; ")}`);
        if (!run.ok) reasons.push(run.reason ?? "browser checks failed");
        matrix.record(consumer, browser, { status: reasons.length ? "failed" : "passed", reason: reasons.join("; ") || undefined, passed: run.passed, total: run.total });
      } catch (error) {
        matrix.record(consumer, browser, { status: "failed", reason: error.message });
      }
    }
  }
  return matrix.assess();
}

/**
 * Runs `body(use)` and releases everything registered with `use(resource, dispose)` in
 * reverse order, whether the body returns or throws. A cleanup failure never hides the
 * body's error; it is attached as `error.cleanupErrors` instead.
 */
export async function withResources(body) {
  const disposers = [];
  const use = (resource, dispose) => {
    disposers.push(() => dispose(resource));
    return resource;
  };
  let failed = false;
  let primary;
  try {
    return await body(use);
  } catch (error) {
    failed = true;
    primary = error;
    throw error;
  } finally {
    const cleanupErrors = [];
    while (disposers.length) {
      try {
        await disposers.pop()();
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (cleanupErrors.length) {
      if (failed && primary && typeof primary === "object") primary.cleanupErrors = cleanupErrors;
      // eslint-disable-next-line no-unsafe-finally
      else if (!failed) throw new AggregateError(cleanupErrors, "resource cleanup failed");
    }
  }
}

export class AssertionFailure extends Error {
  constructor(failed) {
    super(failed.map((check) => `${check.name}: ${check.detail ?? "failed"}`).join("\n"));
    this.name = "AssertionFailure";
    this.failed = failed;
  }
}

/** CodeMirror's own platform test (view/src/browser.ts): Mod is Cmd when navigator.platform says Mac. */
export function keyboardPlatform(navigatorPlatform) {
  if (/Mac/.test(navigatorPlatform)) return { name: "mac", mod: "Meta" };
  if (/Linux|X11/.test(navigatorPlatform)) return { name: "linux", mod: "Control" };
  return { name: "windows", mod: "Control" };
}

/** Real-keyboard checks against the editors from fixtures/shared/acceptance.ts keyboardTargets(). */
export async function keyboardChecks(page, platform) {
  const results = [];
  const mod = platform.mod;
  const text = (name) => page.evaluate((target) => window.__ZE_KEYBOARD__[target].getText(), name);
  const selection = (name) => page.evaluate((target) => window.__ZE_KEYBOARD__[target].getSelection(), name);
  const focusEnd = async (name) => {
    await page.click(`#keyboard-${name} .cm-content`);
    await page.keyboard.press("ControlOrMeta+End");
  };
  const push = (label, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    results.push({ name: `keyboard: ${label}`, ok, detail: ok ? undefined : `expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}` });
  };
  const expectText = async (name, label, expected) => push(label, await text(name), expected);
  const expectSelection = async (name, label, expected) => push(label, await selection(name), expected);

  await focusEnd("list");
  await page.keyboard.press("Enter");
  await expectText("list", "Enter continues a bullet list", "- item\n- ");
  await page.keyboard.type("next");
  await page.keyboard.press("Tab");
  await expectText("list", "Tab indents a list item", "- item\n  - next");
  await page.keyboard.press("Shift+Tab");
  await expectText("list", "Shift+Tab outdents a list item", "- item\n- next");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expectText("list", "Enter on an empty item exits the list", "- item\n- next\n");

  await focusEnd("ordered");
  await page.keyboard.press("Enter");
  await expectText("ordered", "Enter increments an ordered list", "1. first\n2. ");

  await focusEnd("plain");
  await page.keyboard.press("Enter");
  await expectText("plain", "plain text has no list continuation", "- item\n");

  await focusEnd("nested");
  await page.keyboard.press("Enter");
  await expectText("nested", "Enter continues a nested item at its indentation", "- item\n  - child\n  - ");
  await page.keyboard.press("Shift+Tab");
  await expectText("nested", "Shift+Tab outdents a continued nested item", "- item\n  - child\n- ");
  await page.keyboard.type("x");
  await page.keyboard.press("Tab");
  await expectText("nested", "Tab re-indents the item", "- item\n  - child\n  - x");

  await page.click("#keyboard-typing .cm-content");
  await page.keyboard.insertText("日本語");
  await page.keyboard.type("abc");
  await page.keyboard.insertText("🎉");
  await expectText("typing", "Japanese, ASCII and emoji input", "日本語abc🎉");
  await page.keyboard.press("ControlOrMeta+z");
  const undone = await text("typing");
  results.push({ name: "keyboard: Mod-z undoes typed input", ok: undone !== "日本語abc🎉" && "日本語abc🎉".startsWith(undone), detail: undone });
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expectText("typing", "Mod-Shift-z redoes typed input", "日本語abc🎉");

  // End-of-document navigation: Mod-Home/Mod-End everywhere, plus Cmd-ArrowUp/Down on macOS.
  const navigation = "first line\nsecond line\nthird line";
  const end = navigation.length;
  await page.click("#keyboard-navigation .cm-content");
  await page.keyboard.press(`${mod}+Home`);
  await expectSelection("navigation", `${mod}+Home moves to the document start`, { anchor: 0, head: 0 });
  await page.keyboard.press(`${mod}+End`);
  await expectSelection("navigation", `${mod}+End moves to the document end`, { anchor: end, head: end });
  await page.keyboard.press(`${mod}+Shift+Home`);
  await expectSelection("navigation", `${mod}+Shift+Home selects to the document start`, { anchor: end, head: 0 });
  if (platform.name === "mac") {
    await page.keyboard.press("Meta+ArrowUp");
    await expectSelection("navigation", "Meta+ArrowUp moves to the document start", { anchor: 0, head: 0 });
    await page.keyboard.press("Meta+ArrowDown");
    await expectSelection("navigation", "Meta+ArrowDown moves to the document end", { anchor: end, head: end });
    await page.keyboard.press("Meta+Shift+ArrowUp");
    await expectSelection("navigation", "Meta+Shift+ArrowUp selects to the document start", { anchor: end, head: 0 });
  }
  await page.keyboard.press(`${mod}+End`);
  await page.keyboard.type("!");
  await expectText("navigation", "typing after end-of-document navigation appends", `${navigation}!`);

  // Undo/redo with the platform's own modifiers (historyKeymap: Mod-z; Mod-y, or Mod-Shift-z on
  // macOS; plus Ctrl-Shift-z on Linux). insertText is one transaction, so one undo step.
  await page.click("#keyboard-history .cm-content");
  await page.keyboard.insertText("alpha");
  await expectText("history", "insertText into the history editor", "alpha");
  if (platform.name === "mac") {
    await page.keyboard.press("Meta+z");
    await expectText("history", "Meta+z undoes on macOS", "");
    await page.keyboard.press("Meta+Shift+z");
    await expectText("history", "Meta+Shift+z redoes on macOS", "alpha");
  } else {
    await page.keyboard.press("Control+z");
    await expectText("history", "Control+z undoes", "");
    await page.keyboard.press("Control+y");
    await expectText("history", "Control+y redoes", "alpha");
    if (platform.name === "linux") {
      await page.keyboard.press("Control+z");
      await page.keyboard.press("Control+Shift+z");
      await expectText("history", "Control+Shift+z redoes on Linux", "alpha");
    }
  }
  return results;
}

/**
 * One consumer x browser run. `serve(dist)` returns `{ url, close }`; `launch(browserName)`
 * returns a Playwright-like browser. The server, the browser and the page are released on
 * every path, including launch, navigation and assertion failures. `entry` is filled in
 * progressively so a caller keeps partial evidence when the run throws.
 */
export async function runBrowserEntry({ browserName, dist, serve, launch, screenshotPath, entry = {}, timeoutMs = 30_000 }) {
  entry.consoleErrors = [];
  entry.checks = [];
  return withResources(async (use) => {
    const server = use(await serve(dist), (owned) => owned.close());
    entry.url = server.url;
    const browser = use(await launch(browserName), (owned) => owned.close());
    entry.browser = { name: browserName, version: browser.version() };
    const page = use(await browser.newPage({ deviceScaleFactor: 1 }), (owned) => owned.close());
    const errors = entry.consoleErrors;
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console: ${message.text()}`);
    });
    page.on("response", (response) => {
      if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`);
    });
    await page.goto(server.url);
    await page.waitForFunction(() => window.__ZE_RESULT__ !== undefined, null, { timeout: timeoutMs });
    const result = await page.evaluate(() => window.__ZE_RESULT__);
    const platform = keyboardPlatform(await page.evaluate(() => navigator.platform));
    entry.platform = platform.name;
    const keyboard = await keyboardChecks(page, platform);
    entry.checks = [...result.results, ...keyboard];
    if (entry.consumer && entry.consumer !== result.fixture) throw new Error("Wrong fixture loaded");
    if (result.fixture === "composer") await markupChecks(page, entry.checks);
    if (screenshotPath) {
      await page.screenshot({ path: screenshotPath, fullPage: true });
      entry.screenshot = screenshotPath;
      await displayChecks(page, screenshotPath, entry.checks);
    }
    if (errors.length) entry.checks.push({ name: "no page or console errors", ok: false, detail: errors.join("\n") });
    const failed = entry.checks.filter((check) => !check.ok);
    if (failed.length) throw new AssertionFailure(failed);
    return entry;
  });
}
