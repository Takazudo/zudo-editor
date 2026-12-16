// Fault-injection tests for the archive inspector. They run on small synthetic
// package directories, so the lightweight test lane needs no build or install.
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { inspectPackageDirectory, packageDirectory, stagedManifest } from "./pack-lib.mjs";

const ENGINE_PACKAGE = "@takazudo/zudo-editor-engine";
const source = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"));
const peers = source.peerDependencies;
const roots = [];

async function fixture(mutate = () => {}) {
  const root = await mkdtemp(join(tmpdir(), "zudo-editor-inspect-"));
  roots.push(root);
  const files = {
    "dist/editing.js": "export {};", "dist/editing.d.ts": "export {};",
    "dist/vim.js": "export {};", "dist/vim.d.ts": "export {};",
    "dist/code.js": 'import { javascript } from "@codemirror/lang-javascript";\nimport { css } from "@codemirror/lang-css";\nimport { tags } from "@lezer/highlight";\nimport { EditorState } from "@codemirror/state";\nimport { theme } from "./code-theme.js";\nexport const createCodeEditor = () => [javascript, css, tags, EditorState, theme];\n',
    "dist/code.d.ts": 'export type { Extension } from "@codemirror/state";\nexport type { CodeEditorTheme } from "./code-theme.js";\nexport declare function createCodeEditor(): unknown;\n',
    "dist/code-theme.js": "export const theme = {};\n",
    "dist/code-theme.d.ts": "export interface CodeEditorTheme { fg: string; }\n",
    "package.json": stagedManifest(source),
    "LICENSE": await readFile(join(packageDirectory, "LICENSE"), "utf8"),
    "README.md": "# readme\n",
    "dist/index.js": 'import { EditorView } from "@codemirror/view";\nimport { mountView } from "./internal/index.js";\nexport const createEditor = () => [EditorView, mountView];\n',
    "dist/index.d.ts": "export declare function createEditor(): unknown;\n",
    "dist/internal/index.js": 'import { EditorState } from "@codemirror/state";\nexport * from "../document.js";\nexport const mountView = EditorState;\n',
    "dist/document.js": "export function computeMinimalContentChange() { return null; }\n",
    "dist/document.d.ts": "export declare function computeMinimalContentChange(): null;\n",
  };
  files["dist/internal/index.js"] += 'import "./list-hanging-indent.js"; import "./markdown-list-indent.js";';
  files["dist/internal/list-hanging-indent.js"] = "export {};";
  files["dist/internal/markdown-list-indent.js"] = "export {};";
  files["dist/document.js"] += 'import "./internal/document.js";';
  files["dist/document.d.ts"] += 'import "./internal/document.js";';
  files["dist/internal/document.js"] = "export {};";
  files["dist/internal/document.d.ts"] = "export {};";
  mutate(files);
  for (const [path, contents] of Object.entries(files)) {
    if (contents === undefined) continue;
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), typeof contents === "string" ? contents : JSON.stringify(contents, null, 2));
  }
  return root;
}

async function errorsFor(mutate) {
  return (await inspectPackageDirectory(await fixture(mutate))).errors;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("archive inspector", () => {
  it("accepts a well-formed candidate", async () => {
    expect(await errorsFor()).toEqual([]);
  });

  it("names a broken export target", async () => {
    const errors = await errorsFor((files) => {
      files["package.json"].exports["./document"].default = "./dist/missing.js";
    });
    expect(errors).toContainEqual(expect.stringContaining('export "./document" points to "./dist/missing.js"'));
  });

  it("rejects exporting the private CodeMirror adapter", async () => {
    const errors = await errorsFor((files) => {
      files["package.json"].exports["./codemirror"] = { types: "./dist/index.d.ts", default: "./dist/internal/index.js" };
    });
    expect(errors).toContainEqual("private adapter ./codemirror must not be exported");
  });

  it("rejects workspace references, dependencies and unbounded peers", async () => {
    const errors = await errorsFor((files) => {
      files["package.json"].dependencies = { "@takazudo/app-defaults": "workspace:*" };
      files["package.json"].peerDependencies["@codemirror/view"] = ">=6";
      files["package.json"].private = true;
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        "unexpected dependency @takazudo/app-defaults@workspace:*",
        "unexpected privacy flag",
        "peer @codemirror/view@>=6 is not bounded to CodeMirror 6",
        "manifest contains a workspace/link/catalog protocol reference",
      ]),
    );
  });

  it("rejects raw TypeScript, tests and stale output", async () => {
    const errors = await errorsFor((files) => {
      files["dist/index.ts"] = "export {};\n";
      files["dist/editor.test.js"] = "export {};\n";
      files["dist/old-module.js"] = "export {};\n";
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        "raw TypeScript implementation in archive: dist/index.ts",
        "development file in archive: dist/editor.test.js",
        "stale or unreachable build output: dist/old-module.js",
      ]),
    );
  });

  it("rejects bundled CodeMirror, absolute paths and source maps", async () => {
    const errors = await errorsFor((files) => {
      files["dist/internal/index.js"] += "class EditorState {}\n//# sourceMappingURL=codemirror.js.map\n";
      files["dist/document.js"] += 'export const origin = "/home/builder/sample/src/document.ts";\n';
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        "dist/internal/index.js appears to bundle CodeMirror (class EditorState)",
        "dist/internal/index.js references a source map that is not shipped",
        "dist/document.js contains an absolute machine-specific path (/home/builder)",
      ]),
    );
  });

  it("rejects Mac, Windows and this machine's absolute paths", async () => {
    const errors = await errorsFor((files) => {
      files["dist/document.js"] += 'export const a = "/var/folders/x1/T/build";\nexport const b = "C:\\\\build";\n';
      files["dist/internal/index.js"] += `export const c = ${JSON.stringify(packageDirectory)};\n`;
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        "dist/document.js contains an absolute machine-specific path (/var/folders/)",
        expect.stringMatching(/^dist\/internal\/index\.js contains this machine's path /),
      ]),
    );
    expect(errors.filter((error) => error.startsWith("dist/document.js"))).toHaveLength(1);
  });

  it("follows triple-slash references in declarations", async () => {
    const errors = await errorsFor((files) => {
      files["dist/index.d.ts"] = '/// <reference types="@codemirror/view" />\n/// <reference path="private.d.ts" />\n' + files["dist/index.d.ts"];
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        'public declarations reference "@codemirror/view"; the public types must stay engine-free',
        'dist/index.d.ts imports "./private.d.ts" without an explicit .js extension',
      ]),
    );
  });

  it("rejects unresolved, extensionless and undeclared imports", async () => {
    const errors = await errorsFor((files) => {
      files["dist/index.js"] = 'import "./codemirror";\nimport "lodash";\nimport "./gone.js";\nimport "./internal/index.js";\n';
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        'dist/index.js imports "./codemirror" without an explicit .js extension',
        "missing file dist/gone.js",
        'JavaScript imports "lodash", which is not a declared peer',
      ]),
    );
  });

  it("rejects a leaked import of the unpublished engine package", async () => {
    const errors = await errorsFor((files) => {
      files["dist/index.js"] = `import { mountView } from "${ENGINE_PACKAGE}";\nexport const createEditor = () => mountView;\n`;
      files["dist/internal/index.js"] = undefined;
    });
    expect(errors).toContainEqual(`JavaScript imports unpublished workspace package "${ENGINE_PACKAGE}"`);
  });

  it("rejects CommonJS output and follows its require calls", async () => {
    const errors = await errorsFor((files) => {
      files["dist/document.js"] = '"use strict";\nexports.computeMinimalContentChange = require("./internal/gone.js").x;\n';
    });
    expect(errors).toEqual(expect.arrayContaining(["dist/document.js is CommonJS; the archive must ship ESM", "missing file dist/internal/gone.js"]));
  });

  it("rejects even reachable extra modules and changed peer floors", async () => {
    const errors = await errorsFor((files) => {
      files["dist/index.js"] += 'import "./internal/app.js";';
      files["dist/internal/app.js"] = "export {};";
      files["package.json"].peerDependencies["@codemirror/state"] = "^6.0.0";
    });
    expect(errors).toContain("unexpected file in archive: dist/internal/app.js");
    expect(errors).toContain("unexpected peerDependencies");
  });

  it("rejects an optional peer in the ordinary graph", async () => {
    const errors = await errorsFor(files => {
      files["dist/internal/index.js"] += 'import "@codemirror/search";';
    });
    expect(errors).toContain("root entry loads optional peer @codemirror/search");
  });

  it("rejects a code dependency in the ordinary graph", async () => {
    const errors = await errorsFor((files) => {
      files["dist/index.js"] += 'import "@codemirror/lang-javascript";';
    });
    expect(errors).toContain("root entry loads code dependency @codemirror/lang-javascript");
  });

  it("allows Extension on the code entry and rejects EditorView", async () => {
    const errors = await errorsFor((files) => {
      files["dist/code.d.ts"] = 'import type { EditorView } from "@codemirror/view";\nexport declare const view: EditorView;\nexport type { CodeEditorTheme } from "./code-theme.js";\n';
    });
    expect(errors).toContain('public declarations reference "@codemirror/view"; the public types must stay engine-free');
    expect(errors).not.toContain('public declarations reference "@codemirror/state"; the public types must stay engine-free');
  });

  it("keeps public declarations and the document entry engine-free", async () => {
    const errors = await errorsFor((files) => {
      files["dist/index.d.ts"] = 'import type { EditorView } from "@codemirror/view";\nexport declare const view: EditorView;\n';
      files["dist/document.js"] = 'import "@codemirror/state";\nexport {};\n';
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        'public declarations reference "@codemirror/view"; the public types must stay engine-free',
        "document entry loads @codemirror/state; it must stay engine-free",
      ]),
    );
  });
});

describe("staged manifest", () => {
  it("derives a public export map from the source manifest", async () => {
    const source = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"));
    const staged = stagedManifest(source);
    expect(source.exports["./codemirror"]).toBeUndefined();
    expect(Object.keys(source.exports)).toEqual([".", "./document", "./editing", "./vim", "./code", "./package.json"]);
    expect(Object.keys(staged.exports)).toEqual([".", "./document", "./editing", "./vim", "./code", "./package.json"]);
    expect(staged).toMatchObject({ private: false, license: "MIT", version: source.version, type: "module" });
    expect(staged.peerDependencies).toEqual(source.peerDependencies);
    expect(staged.dependencies).toEqual({
      "@codemirror/lang-javascript": "^6.2.5",
      "@codemirror/lang-css": "^6.3.1",
      "@lezer/highlight": "^1.2.5",
    });
    expect(staged).not.toHaveProperty("devDependencies");
    expect(staged).not.toHaveProperty("scripts");
  });

  it("refuses an unbounded source peer range", () => {
    expect(() =>
      stagedManifest({
        name: "x",
        version: "0.0.0",
        dependencies: source.dependencies,
        peerDependencies: { ...peers, "@codemirror/state": ">=6" },
      }),
    ).toThrow(/@codemirror\/state.*caret range within major 6/);
  });
});
it("rejects substituted types and application imports", async () => {
  const errors = await errorsFor((files) => {
    files["package.json"].exports["."].types = "./dist/document.d.ts";
    files["dist/index.js"] += 'import "@takazudo/app-defaults";';
  });
  expect(errors).toContain("unexpected exports");
  expect(errors).toContainEqual(expect.stringContaining("unpublished workspace package"));
});

it("preserves an explicit private rehearsal profile", () => {
  const legacy = { ...source, version: "0.0.0", private: true };
  expect(() => stagedManifest(legacy)).toThrow();
  expect(stagedManifest(legacy, true)).toMatchObject({ private: true, version: "0.0.0" });
  expect(() => stagedManifest({ ...source, version: "0.0.0" })).toThrow();
  expect(() => stagedManifest({ ...source, private: true })).toThrow();
});

it.each([undefined, "other terms"])("rejects missing or substituted license text %s", async license => {
  expect(await errorsFor(files => { files.LICENSE = license; })).toContain("missing or incorrect LICENSE");
});

it("rejects metadata inconsistent with the approved public candidate", async () => {
  const errors = await errorsFor(files => { files["package.json"].license = "UNLICENSED"; });
  expect(errors).toContain("manifest differs from the expected candidate");
});

it("requires a complete inventory even for an existing tarball", async () => {
  expect(await errorsFor(files => { delete files["README.md"]; })).toContain("incomplete archive inventory");
});
