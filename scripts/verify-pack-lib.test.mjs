// @vitest-environment node
// Negative tests for verify-pack's runner: strict arguments, the requested matrix and
// resource release on injected failures. Fakes stand in for the server and browser.
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AssertionFailure,
  createMatrix,
  executeMatrix,
  keyboardPlatform,
  parseArguments,
  runBrowserEntry,
  UsageError,
  withResources,
} from "./verify-pack-lib.mjs";

describe("parseArguments", () => {
  it("defaults to every consumer in Chromium", () => {
    expect(parseArguments([])).toEqual({ help: false, out: undefined, consumers: ["composer", "doc-cloud"], browsers: ["chromium"], tarball: undefined });
  });

  it("accepts comma lists for consumers and browsers", () => {
    expect(parseArguments(["--only", "doc-cloud", "--browser", "chromium,webkit", "--out", "/x"], { platform: "darwin" })).toEqual({
      help: false,
      out: "/x",
      consumers: ["doc-cloud"],
      browsers: ["chromium", "webkit"],
      tarball: undefined,
    });
  });

  it("accepts WebKit on macOS", () => {
    expect(parseArguments(["--browser", "webkit"], { platform: "darwin" }).browsers).toEqual(["webkit"]);
  });

  it.each([["linux"], ["win32"]])("rejects WebKit on %s, alone or combined", (platform) => {
    for (const browsers of ["webkit", "chromium,webkit"]) {
      expect(() => parseArguments(["--browser", browsers], { platform })).toThrow(UsageError);
      expect(() => parseArguments(["--browser", browsers], { platform })).toThrow(/WebKit acceptance runs on the owner's Mac only/);
    }
    expect(parseArguments(["--browser", "chromium"], { platform }).browsers).toEqual(["chromium"]);
  });

  it("accepts an existing --tarball as an absolute path", () => {
    const seen = [];
    const parsed = parseArguments(["--tarball", "candidate.tgz"], { fileExists: (path) => (seen.push(path), true) });
    expect(parsed.tarball).toBe(resolve("candidate.tgz"));
    expect(seen).toEqual([resolve("candidate.tgz")]);
  });

  it.each([
    [["--tarball"], /--tarball needs a value/],
    [["--tarball", ""], /--tarball needs a non-empty value/],
    [["--tarball", "--only", "composer"], /--tarball needs a value/],
    [["--tarball", "missing.tgz"], /--tarball .*missing\.tgz is not an existing file/],
    [["--tarball", "a.tgz", "--tarball", "a.tgz"], /--tarball given more than once/],
  ])("rejects tarball arguments %j", (argv, message) => {
    expect(() => parseArguments(argv, { fileExists: () => false })).toThrow(message);
  });

  it("rejects a --tarball that is a directory", () => {
    expect(() => parseArguments(["--tarball", import.meta.dirname])).toThrow(/is not an existing file/);
  });

  it.each([
    [["--only", "bogus"], /--only has unknown value\(s\) bogus/],
    [["--only"], /--only needs a value/],
    [["--only", "--out", "x"], /--only needs a value/],
    [["--only", ""], /--only needs a non-empty value/],
    [["--only", ","], /--only has an empty entry/],
    [["--only", "composer,"], /--only has an empty entry/],
    [["--only", "composer,composer"], /--only repeats composer/],
    [["--only", "composer", "--only", "doc-cloud"], /--only given more than once/],
    [["--browser", "firefox"], /--browser has unknown value\(s\) firefox/],
    [["--browser"], /--browser needs a value/],
    [["--browser", " "], /--browser needs a non-empty value/],
    [["--browser", "webkit,,chromium"], /--browser has an empty entry/],
    [["--out"], /--out needs a value/],
    [["--out", ""], /--out needs a non-empty value/],
    [["--outdir", "x"], /unknown option --outdir/],
    [["--only=composer"], /unknown option --only=composer/],
    [["composer"], /unexpected argument "composer"/],
  ])("rejects %j", (argv, message) => {
    expect(() => parseArguments(argv)).toThrow(UsageError);
    expect(() => parseArguments(argv)).toThrow(message);
  });

  it("exits non-zero before any work for an invalid --only value", () => {
    const script = join(import.meta.dirname, "verify-pack.mjs");
    for (const argv of [["--only", "bogus"], ["--only"], ["--browser", "firefox"], ["--only", ","], ["--tarball", "/nonexistent/zudo-editor.tgz"]]) {
      const run = spawnSync(process.execPath, [script, ...argv], { encoding: "utf8", timeout: 30_000 });
      expect(run.status, argv.join(" ")).toBe(2);
      expect(run.stderr).toContain("Usage:");
      expect(run.stdout).not.toContain("work directory");
    }
  }, 120_000);
});

describe("requested matrix", () => {
  it("refuses an empty request", () => {
    expect(() => createMatrix([], ["chromium"])).toThrow(/empty/);
    expect(() => createMatrix(["composer"], [])).toThrow(/empty/);
  });

  it("passes only when every requested entry passed", () => {
    const matrix = createMatrix(["composer"], ["chromium", "webkit"]);
    matrix.record("composer", "chromium", { status: "passed" });
    matrix.record("composer", "webkit", { status: "passed" });
    expect(matrix.assess().ok).toBe(true);
  });

  it("fails when a requested entry never executed", () => {
    const matrix = createMatrix(["composer", "doc-cloud"], ["chromium", "webkit"]);
    matrix.record("composer", "chromium", { status: "passed" });
    matrix.record("composer", "webkit", { status: "passed" });
    matrix.record("doc-cloud", "chromium", { status: "passed" });
    const verdict = matrix.assess();
    expect(verdict.ok).toBe(false);
    expect(verdict.failures).toEqual(["doc-cloud x webkit never executed"]);
    expect(verdict.entries.at(-1)).toMatchObject({ consumer: "doc-cloud", browser: "webkit", status: "missing" });
  });

  it("fails on skipped, failed, unrequested and duplicated entries", () => {
    const matrix = createMatrix(["composer", "doc-cloud"], ["webkit"]);
    matrix.record("composer", "webkit", { status: "skipped", reason: "install failed" });
    matrix.record("doc-cloud", "webkit", { status: "failed", reason: "2 checks failed" });
    matrix.record("doc-cloud", "webkit", { status: "passed" });
    matrix.record("composer", "chromium", { status: "passed" });
    expect(matrix.assess().failures).toEqual([
      "doc-cloud x webkit was recorded more than once",
      "composer x chromium ran but was not requested",
      "composer x webkit was skipped: install failed",
      "doc-cloud x webkit failed: 2 checks failed",
    ]);
  });
});

describe("executeMatrix", () => {
  const ready = async () => ({ ready: true, failedSteps: [] });
  const passing = async () => ({ ok: true, passed: 3, total: 3 });

  it("runs every consumer x browser entry once", async () => {
    const calls = [];
    const matrix = createMatrix(["composer", "doc-cloud"], ["chromium", "webkit"]);
    const verdict = await executeMatrix({
      matrix,
      consumers: ["composer", "doc-cloud"],
      browsers: ["chromium", "webkit"],
      prepare: async (consumer) => (calls.push(`prepare ${consumer}`), { ready: true, failedSteps: [] }),
      runEntry: async (consumer, browser) => (calls.push(`${consumer} ${browser}`), { ok: true, passed: 1, total: 1 }),
    });
    expect(verdict.ok).toBe(true);
    expect(calls).toEqual(["prepare composer", "composer chromium", "composer webkit", "prepare doc-cloud", "doc-cloud chromium", "doc-cloud webkit"]);
  });

  it("fails when a loop never reaches a requested consumer", async () => {
    const matrix = createMatrix(["composer", "doc-cloud"], ["chromium"]);
    const verdict = await executeMatrix({ matrix, consumers: ["composer"], browsers: ["chromium"], prepare: ready, runEntry: passing });
    expect(verdict.ok).toBe(false);
    expect(verdict.failures).toEqual(["doc-cloud x chromium never executed"]);
  });

  it("records skipped entries when preparation fails or throws", async () => {
    const matrix = createMatrix(["composer", "doc-cloud"], ["chromium"]);
    const verdict = await executeMatrix({
      matrix,
      consumers: ["composer", "doc-cloud"],
      browsers: ["chromium"],
      prepare: async (consumer) => {
        if (consumer === "composer") return { ready: false, reason: "the isolated install failed" };
        throw new Error("disk full");
      },
      runEntry: passing,
    });
    expect(verdict.failures).toEqual(["composer x chromium was skipped: the isolated install failed", "doc-cloud x chromium was skipped: preparation threw: disk full"]);
  });

  it("fails an entry whose browser run throws, fails checks or follows a failed consumer step", async () => {
    const matrix = createMatrix(["composer"], ["chromium", "webkit"]);
    const verdict = await executeMatrix({
      matrix,
      consumers: ["composer"],
      browsers: ["chromium", "webkit"],
      prepare: async () => ({ ready: true, failedSteps: ["composer: typecheck with skipLibCheck disabled"] }),
      runEntry: async (consumer, browser) => {
        if (browser === "webkit") throw new Error("browserType.launch: Executable doesn't exist");
        return { ok: false, reason: "keyboard: Tab indents a list item", passed: 2, total: 3 };
      },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.failures).toEqual([
      "composer x chromium failed: consumer step(s) failed: composer: typecheck with skipLibCheck disabled; keyboard: Tab indents a list item",
      "composer x webkit failed: browserType.launch: Executable doesn't exist",
    ]);
  });
});

describe("withResources", () => {
  it("releases resources in reverse order and keeps the body's error", async () => {
    const released = [];
    const error = await withResources(async (use) => {
      use("a", (name) => released.push(name));
      use("b", () => {
        released.push("b");
        throw new Error("close failed");
      });
      use("c", (name) => released.push(name));
      throw new Error("body failed");
    }).catch((caught) => caught);
    expect(error.message).toBe("body failed");
    expect(error.cleanupErrors.map((cleanup) => cleanup.message)).toEqual(["close failed"]);
    expect(released).toEqual(["c", "b", "a"]);
  });

  it("reports a cleanup failure after a successful body", async () => {
    await expect(withResources(async (use) => use(1, () => Promise.reject(new Error("leak"))))).rejects.toThrow(AggregateError);
  });
});

function fakeWorld({ failLaunch = false, failGoto = false, failingCheck = false, keyboardText } = {}) {
  const state = { serverClosed: 0, browserClosed: 0, pageClosed: 0, launched: 0, pressed: [] };
  const keyboardTexts = {
    list: ["- item\n- ", "- item\n  - next", "- item\n- next", "- item\n- next\n"],
    ordered: ["1. first\n2. "],
    plain: ["- item\n"],
    nested: ["- item\n  - child\n  - ", "- item\n  - child\n- ", "- item\n  - child\n  - x"],
    typing: ["日本語abc🎉", "日本語abc", "日本語abc🎉"],
    navigation: ["first line\nsecond line\nthird line!"],
    history: ["alpha", "", "alpha"],
  };
  const page = {
    on() {},
    async goto() {
      if (failGoto) throw new Error("page.goto: net::ERR_CONNECTION_REFUSED");
    },
    async waitForFunction() {},
    async click() {},
    async screenshot() {},
    keyboard: {
      press: async (key) => state.pressed.push(key),
      type: async () => {},
      insertText: async () => {},
    },
    async evaluate(fn, target) {
      const source = fn.toString();
      if (source.includes("__ZE_RESULT__")) return { fixture: "fake", results: [{ name: "api", ok: !failingCheck, detail: failingCheck ? "boom" : undefined }] };
      if (source.includes("navigator.platform")) return "MacIntel";
      if (source.includes("getSelection")) {
        const end = "first line\nsecond line\nthird line".length;
        const sequence = [{ anchor: 0, head: 0 }, { anchor: end, head: end }, { anchor: end, head: 0 }, { anchor: 0, head: 0 }, { anchor: end, head: end }, { anchor: end, head: 0 }];
        state.selectionIndex = (state.selectionIndex ?? -1) + 1;
        return sequence[state.selectionIndex];
      }
      const queue = keyboardText?.[target] ?? keyboardTexts[target];
      return queue.shift();
    },
    async close() {
      state.pageClosed++;
    },
  };
  const serve = async () => ({ url: "http://127.0.0.1:1/", close: async () => void state.serverClosed++ });
  const launch = async () => {
    state.launched++;
    if (failLaunch) throw new Error("browserType.launch: Executable doesn't exist");
    return { version: () => "1.0", newPage: async () => page, close: async () => void state.browserClosed++ };
  };
  return { state, serve, launch };
}

describe("runBrowserEntry cleanup", () => {
  it("passes against a fake page and releases everything", async () => {
    const { state, serve, launch } = fakeWorld();
    const entry = {};
    await runBrowserEntry({ browserName: "webkit", dist: "/dist", serve, launch, entry });
    expect(entry.checks.every((check) => check.ok)).toBe(true);
    expect(entry.browser).toEqual({ name: "webkit", version: "1.0" });
    expect(entry.platform).toBe("mac");
    expect(state.pressed).toContain("Meta+z");
    expect(state.pressed).toContain("Meta+Shift+z");
    expect(state.pressed).toContain("Meta+ArrowDown");
    expect(state).toMatchObject({ serverClosed: 1, browserClosed: 1, pageClosed: 1 });
  });

  it("closes the server when the browser launch fails", async () => {
    const { state, serve, launch } = fakeWorld({ failLaunch: true });
    await expect(runBrowserEntry({ browserName: "webkit", dist: "/dist", serve, launch })).rejects.toThrow(/Executable doesn't exist/);
    expect(state).toMatchObject({ launched: 1, serverClosed: 1, browserClosed: 0 });
  });

  it("closes the page, browser and server when navigation fails", async () => {
    const { state, serve, launch } = fakeWorld({ failGoto: true });
    await expect(runBrowserEntry({ browserName: "chromium", dist: "/dist", serve, launch })).rejects.toThrow(/ERR_CONNECTION_REFUSED/);
    expect(state).toMatchObject({ serverClosed: 1, browserClosed: 1, pageClosed: 1 });
  });

  it("closes everything and keeps the evidence when an assertion fails", async () => {
    const { state, serve, launch } = fakeWorld({ failingCheck: true });
    const entry = {};
    const error = await runBrowserEntry({ browserName: "chromium", dist: "/dist", serve, launch, entry }).catch((caught) => caught);
    expect(error).toBeInstanceOf(AssertionFailure);
    expect(error.failed).toEqual([{ name: "api", ok: false, detail: "boom" }]);
    expect(entry.checks.length).toBeGreaterThan(1);
    expect(state).toMatchObject({ serverClosed: 1, browserClosed: 1, pageClosed: 1 });
  });

  it("fails a keyboard expectation instead of loosening it", async () => {
    const { serve, launch } = fakeWorld({ keyboardText: { history: ["alpha", "alpha", "alpha"] } });
    const error = await runBrowserEntry({ browserName: "webkit", dist: "/dist", serve, launch }).catch((caught) => caught);
    expect(error).toBeInstanceOf(AssertionFailure);
    expect(error.failed.map((check) => check.name)).toEqual(["keyboard: Meta+z undoes on macOS"]);
  });
});

describe("keyboardPlatform", () => {
  it("follows CodeMirror's Mod mapping", () => {
    expect(keyboardPlatform("MacIntel")).toEqual({ name: "mac", mod: "Meta" });
    expect(keyboardPlatform("Linux x86_64")).toEqual({ name: "linux", mod: "Control" });
    expect(keyboardPlatform("Win32")).toEqual({ name: "windows", mod: "Control" });
  });
});
