// Build, stage, pack and inspect the @takazudo/zudo-editor candidate.
// Nothing here writes inside the package directory: every artifact goes to a
// caller-supplied directory (a fresh temporary directory by default).
import { releasable } from "./release-gates.mjs";
import { isDeepStrictEqual } from "node:util";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const repositoryDirectory = realpathSync(packageDirectory);

export const PUBLIC_ENTRIES = {
  ".": "index",
  "./document": "document",
  "./editing": "editing",
  "./vim": "vim",
  "./code": "code",
};
export const PRIVATE_SUBPATHS = ["./codemirror"];
export const CODEMIRROR_PEERS = [
  "@codemirror/commands",
  "@codemirror/lang-markdown",
  "@codemirror/language",
  "@codemirror/state",
  "@codemirror/view",
];
// Direct dependencies, not peers: their ranges accept the host's view 6.43 line,
// so pnpm reuses that installation instead of nesting a second EditorView.
// A peer would force every Markdown host to declare them. See ADR 2.
export const CODE_DEPENDENCIES = {
  "@codemirror/lang-javascript": "^6.2.5",
  "@codemirror/lang-css": "^6.3.1",
  "@lezer/highlight": "^1.2.5",
};
export const SINGLE_INSTALL_PACKAGES = [
  ...CODEMIRROR_PEERS,
  ...Object.keys(CODE_DEPENDENCIES),
  "@lezer/common",
];
const CODE_ENTRY_DECLARATIONS = new Set(["code.d.ts", "code-theme.d.ts"]);
const CODE_TYPE_SPECIFIER = "@codemirror/state";
const optionalPeers = ["@codemirror/autocomplete", "@codemirror/language-data", "@codemirror/search", "@replit/codemirror-vim"];
const PEER_RANGE = /^\^6\.\d+\.\d+$/;
const STAGED_FILES = new Set([
  "dist/editing.js", "dist/editing.d.ts", "dist/vim.js", "dist/vim.d.ts",
  "dist/code.js", "dist/code.d.ts", "dist/code-theme.js", "dist/code-theme.d.ts",
  "package.json", "README.md", "LICENSE", "dist/index.js", "dist/index.d.ts",
  "dist/document.js", "dist/document.d.ts", "dist/internal/document.js",
  "dist/internal/document.d.ts", "dist/internal/index.js",
  "dist/internal/list-hanging-indent.js", "dist/internal/markdown-list-indent.js",
]);
const WORKSPACE_PACKAGE = /^@takazudo\//;
const ABSOLUTE_PATH =
  /(?:\/home\/[\w.-]+|\/Users\/[\w.-]+|\/root\/|\/Volumes\/|\/private\/var\/|\/var\/folders\/|\/tmp\/|\/opt\/|[A-Za-z]:\\{1,2}|file:\/\/)/;
const MACHINE_PATHS = [repositoryDirectory, realpathSync(tmpdir())];
const WORKSPACE_PROTOCOL = /\b(?:workspace|link|catalog|portal):/;
// Class declarations that only exist inside CodeMirror's own distribution files.
const BUNDLED_CODEMIRROR = /class \w*(?:EditorView|EditorState|ChangeSet|LRLanguage|HistoryState)\b/;

export function sanitizedEnv(extra = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key !== "npm_config_cache" && /^(npm_|NPM_|PNPM_|pnpm_)/.test(key) || key === "NODE_PATH" || key === "NODE_OPTIONS") continue;
    if (key === "INIT_CWD" || key === "COREPACK_ROOT") continue;
    env[key] = value;
  }
  return { ...env, ...extra };
}

export function run(command, args, { cwd, env = sanitizedEnv(), capture = true } = {}) {
  return execFileSync(command, args, {
    cwd,
    env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
}

function codeDependencies(source) {
  const declared = source.dependencies ?? {};
  const dependencies = {};
  for (const [name, range] of Object.entries(CODE_DEPENDENCIES)) {
    if (declared[name] !== range) {
      throw new Error(`source dependencies["${name}"] must be ${range} (found ${declared[name] ?? "nothing"})`);
    }
    dependencies[name] = range;
  }
  for (const name of Object.keys(declared)) {
    if (!Object.hasOwn(CODE_DEPENDENCIES, name)) throw new Error(`unexpected source dependency ${name}`);
  }
  return dependencies;
}

/** The staged manifest is derived from, and never written back to, the source manifest. */
export function stagedManifest(source, privateBuild = false) {
  const dependencies = codeDependencies(source);
  const peerDependencies = {};
  for (const name of [...CODEMIRROR_PEERS, ...optionalPeers]) {
    const range = source.peerDependencies?.[name];
    if (!range || !PEER_RANGE.test(range)) {
      throw new Error(`source peerDependencies["${name}"] must be a caret range within major 6 (found ${range ?? "nothing"})`);
    }
    peerDependencies[name] = range;
  }
  if (privateBuild) {
    if (source.private !== true || source.version !== "0.0.0") throw new Error("expected private 0.0.0");
    if (source.name !== "@takazudo/zudo-editor") throw new Error("unexpected package");
  } else {
    releasable(source, source.version);
  }
  const exports = {};
  for (const [subpath, file] of Object.entries(PUBLIC_ENTRIES)) {
    exports[subpath] = { types: `./dist/${file}.d.ts`, default: `./dist/${file}.js` };
  }
  exports["./package.json"] = "./package.json";
  return {
    name: source.name,
    version: source.version,
    private: source.private,
    description: source.description,
    author: source.author,
    license: source.license,
    repository: source.repository,
    publishConfig: source.publishConfig,
    type: "module",
    sideEffects: false,
    main: "./dist/index.js",
    types: "./dist/index.d.ts",
    exports,
    files: ["dist", "README.md", "LICENSE"],
    dependencies,
    peerDependencies,
    peerDependenciesMeta: Object.fromEntries(optionalPeers.map(name => [name, {optional:true}])),
  };
}

async function listFiles(root, base = root) {
  const out = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full, base)));
    else out.push(relative(base, full).split(sep).join("/"));
  }
  return out.sort();
}

async function expectedManifest(privateBuild) {
  const source = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"));
  return stagedManifest(privateBuild ? { ...source, private: true, version: "0.0.0" } : source, privateBuild);
}

export async function buildStaging(workDirectory, privateBuild = false) {
  const compiled = join(workDirectory, "compiled");
  const staging = join(workDirectory, "package");
  run(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.build.json", "--outDir", compiled], {
    cwd: packageDirectory, capture: false,
  });
  const manifest = await expectedManifest(privateBuild);
  const graph = await reachableFiles(compiled, manifest);
  if (graph.errors.length) throw new Error(`compiled output is not packable:\n- ${graph.errors.join("\n- ")}`);
  for (const file of graph.files) {
    await mkdir(dirname(join(staging, "dist", file)), { recursive: true });
    await cp(join(compiled, file), join(staging, "dist", file));
  }
  await writeFile(join(staging, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  for (const file of ["README.md", "LICENSE"]) await cp(join(packageDirectory, file), join(staging, file));
  // Archive modes must be independent of the builder's umask.
  for (const file of await listFiles(staging)) await chmod(join(staging, file), 0o644);
  return { staging, compiledFiles: await listFiles(compiled), manifest };
}

function specifiers(code) {
  const found = [];
  const pattern = /(?:^|[\s;}])(?:import|export)\s*(?:type\s+)?(?:[^'";]*?\sfrom\s*)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
  for (const match of code.matchAll(pattern)) found.push(match[1] ?? match[2]);
  for (const match of code.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)) found.push(match[1]);
  for (const match of code.matchAll(/^\/\/\/\s*<reference\s+(types|path)="([^"]+)"/gm)) {
    found.push(match[1] === "types" ? match[2] : match[2].startsWith(".") ? match[2] : `./${match[2]}`);
  }
  return found;
}

/** Walk relative imports from the export targets inside a dist directory. */
async function reachableFiles(dist, manifest) {
  const errors = [];
  const files = new Set();
  const external = { js: new Set(), dts: new Set() };
  const declarationRefs = new Map();
  const queue = [];
  for (const target of Object.values(manifest.exports)) {
    if (typeof target === "string") continue;
    for (const file of [target.types, target.default]) queue.push(file.replace(/^\.\/dist\//, ""));
  }
  while (queue.length) {
    const file = queue.shift();
    if (files.has(file)) continue;
    const path = join(dist, file);
    if (!existsSync(path)) {
      errors.push(`missing file dist/${file}`);
      continue;
    }
    files.add(file);
    const kind = file.endsWith(".d.ts") ? "dts" : "js";
    for (const spec of specifiers(await readFile(path, "utf8"))) {
      if (!spec.startsWith(".")) {
        external[kind].add(spec);
        if (kind === "dts") {
          const refs = declarationRefs.get(file) ?? new Set();
          refs.add(spec);
          declarationRefs.set(file, refs);
        }
        continue;
      }
      if (!/\.js$/.test(spec)) {
        errors.push(`dist/${file} imports "${spec}" without an explicit .js extension`);
        continue;
      }
      const resolved = posix.normalize(posix.join(posix.dirname(file), spec));
      if (resolved.startsWith("..")) {
        errors.push(`dist/${file} imports "${spec}" outside the package`);
        continue;
      }
      queue.push(kind === "dts" ? resolved.replace(/\.js$/, ".d.ts") : resolved);
    }
  }
  return { files: [...files].sort(), errors, external, declarationRefs };
}

/** Graph of a single entry's JavaScript, used to prove the document entry is engine-free. */
async function entryGraph(root, entryFile) {
  const seen = new Set();
  const bare = new Set();
  const queue = [entryFile];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file) || !existsSync(join(root, file))) continue;
    seen.add(file);
    for (const spec of specifiers(await readFile(join(root, file), "utf8"))) {
      if (spec.startsWith(".")) {
        const next = posix.normalize(posix.join(posix.dirname(file), spec));
        if (!next.startsWith("..") && next.endsWith(".js")) queue.push(next);
      }
      else bare.add(spec);
    }
  }
  return { files: [...seen].sort(), bare: [...bare].sort() };
}

/**
 * Inspect an extracted package directory (the `package/` folder of a tarball).
 * Returns every problem found rather than stopping at the first.
 */
export async function inspectPackageDirectory(root, privateBuild = false) {
  const errors = [];
  const manifestPath = join(root, "package.json");
  if (!existsSync(manifestPath)) return { errors: ["package.json is missing"], report: null };
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch (error) {
    return { errors: [`package.json is not valid JSON: ${error.message}`], report: null };
  }

  if (manifest.name !== "@takazudo/zudo-editor") errors.push(`manifest name is ${manifest.name}`);
  const expected = await expectedManifest(privateBuild);
  if (!isDeepStrictEqual(manifest, expected)) errors.push("manifest differs from the expected candidate");
  const license = join(root, "LICENSE");
  if (!existsSync(license) || !(await readFile(license)).equals(await readFile(join(packageDirectory, "LICENSE")))) {
    errors.push("missing or incorrect LICENSE");
  }
  for (const key of ["main", "types", "exports", "peerDependencies"]) {
    if (!isDeepStrictEqual(manifest[key], expected[key])) errors.push("unexpected " + key);
  }
  if (manifest.private !== expected.private) errors.push("unexpected privacy flag");
  if (manifest.type !== "module") errors.push('manifest type must be "module"');
  for (const field of ["devDependencies", "optionalDependencies", "bundleDependencies", "bundledDependencies", "scripts"]) {
    if (manifest[field] && Object.keys(manifest[field]).length) errors.push(`manifest must not declare ${field}`);
  }
  const declaredDependencies = manifest.dependencies ?? {};
  for (const [name, range] of Object.entries(declaredDependencies)) {
    if (CODE_DEPENDENCIES[name] !== range) errors.push(`unexpected dependency ${name}@${range}`);
  }
  for (const name of Object.keys(CODE_DEPENDENCIES)) {
    if (declaredDependencies[name] !== CODE_DEPENDENCIES[name]) errors.push(`missing code dependency ${name}`);
  }
  const exportKeys = Object.keys(manifest.exports ?? {}).sort();
  const expectedKeys = [...Object.keys(PUBLIC_ENTRIES), "./package.json"].sort();
  if (JSON.stringify(exportKeys) !== JSON.stringify(expectedKeys)) {
    errors.push(`export map keys are ${JSON.stringify(exportKeys)}, expected ${JSON.stringify(expectedKeys)}`);
  }
  for (const subpath of PRIVATE_SUBPATHS) {
    if (manifest.exports?.[subpath]) errors.push(`private adapter ${subpath} must not be exported`);
  }
  for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
    const targets = typeof target === "string" ? [target] : Object.values(target);
    for (const file of targets) {
      if (typeof file !== "string" || !existsSync(join(root, file))) {
        errors.push(`export "${subpath}" points to ${JSON.stringify(file)}, which is not in the archive`);
      }
    }
  }
  const peers = manifest.peerDependencies ?? {};
  for (const name of CODEMIRROR_PEERS) {
    if (!peers[name]) errors.push(`missing peer dependency ${name}`);
    else if (!PEER_RANGE.test(peers[name])) errors.push(`peer ${name}@${peers[name]} is not bounded to CodeMirror 6`);
  }
  for (const name of Object.keys(peers)) {
    if (![...CODEMIRROR_PEERS, ...optionalPeers].includes(name)) errors.push(`unexpected peer dependency ${name}`);
  }
  const manifestText = JSON.stringify(manifest);
  if (WORKSPACE_PROTOCOL.test(manifestText)) errors.push("manifest contains a workspace/link/catalog protocol reference");

  const files = await listFiles(root);
  if (!isDeepStrictEqual(files, [...STAGED_FILES].sort())) errors.push("incomplete archive inventory");
  for (const file of files) {
    if (!STAGED_FILES.has(file)) errors.push(`unexpected file in archive: ${file}`);
    if (/\.test\.|\.spec\.|(^|\/)(node_modules|src|fixtures|scripts)\//.test(file)) errors.push(`development file in archive: ${file}`);
    if (/\.tsx?$/.test(file) && !file.endsWith(".d.ts")) errors.push(`raw TypeScript implementation in archive: ${file}`);
    if (/@codemirror/.test(file)) errors.push(`bundled CodeMirror path in archive: ${file}`);
  }
  for (const file of files) {
    const text = await readFile(join(root, file), "utf8");
    if (ABSOLUTE_PATH.test(text)) errors.push(`${file} contains an absolute machine-specific path (${text.match(ABSOLUTE_PATH)[0]})`);
    for (const path of MACHINE_PATHS) if (text.includes(path)) errors.push(`${file} contains this machine's path ${path}`);
    if (file !== "package.json" && file !== "README.md" && WORKSPACE_PROTOCOL.test(text)) errors.push(`${file} contains a workspace protocol reference`);
    if (BUNDLED_CODEMIRROR.test(text)) errors.push(`${file} appears to bundle CodeMirror (${text.match(BUNDLED_CODEMIRROR)[0]})`);
    if (file.endsWith(".js") && /\brequire\(|\bexports\.|\bmodule\.exports\b|^"use strict";/m.test(text)) errors.push(`${file} is CommonJS; the archive must ship ESM`);
    if (/sourceMappingURL=/.test(text)) errors.push(`${file} references a source map that is not shipped`);
  }

  const distFiles = files.filter((file) => file.startsWith("dist/")).map((file) => file.slice(5));
  const graph = await reachableFiles(join(root, "dist"), expected);
  errors.push(...graph.errors);
  for (const file of distFiles) {
    if (!graph.files.includes(file)) errors.push(`stale or unreachable build output: dist/${file}`);
  }
  for (const spec of graph.external.js) {
    if (WORKSPACE_PACKAGE.test(spec)) errors.push(`JavaScript imports unpublished workspace package "${spec}"`);
    else if (!peers[spec] && !Object.hasOwn(CODE_DEPENDENCIES, spec)) {
      errors.push(`JavaScript imports "${spec}", which is not a declared peer`);
    }
  }
  for (const [file, specs] of graph.declarationRefs) {
    for (const spec of specs) {
      if (CODE_ENTRY_DECLARATIONS.has(file) && spec === CODE_TYPE_SPECIFIER) continue;
      errors.push(`public declarations reference "${spec}"; the public types must stay engine-free`);
    }
  }
  const ordinary = await entryGraph(join(root, "dist"), "index.js");
  for (const spec of ordinary.bare) {
    if (optionalPeers.includes(spec)) errors.push("root entry loads optional peer " + spec);
    if (Object.hasOwn(CODE_DEPENDENCIES, spec)) errors.push("root entry loads code dependency " + spec);
  }
  const documentEntry = await entryGraph(join(root, "dist"), "document.js");
  if (documentEntry.bare.length) errors.push(`document entry loads ${documentEntry.bare.join(", ")}; it must stay engine-free`);

  return {
    errors,
    report: {
      manifest,
      files,
      jsExternals: [...graph.external.js].sort(),
      declarationExternals: [...graph.external.dts].sort(),
      documentEntryFiles: documentEntry.files,
    },
  };
}

export async function sha256(path) {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

/** npm pack normalizes mtimes and ordering, so identical input yields an identical archive. */
export async function packDirectory(staging, destination) {
  await mkdir(destination, { recursive: true });
  const output = run("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", destination], { cwd: staging });
  const [result] = JSON.parse(output);
  return join(destination, result.filename);
}

/** npm's own file list, which reports sizes portably (GNU and BSD tar differ). */
export function packMetadata(staging) {
  const [result] = JSON.parse(run("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: staging }));
  return result;
}

export async function extractTarball(tarball, destination) {
  await mkdir(destination, { recursive: true });
  run("tar", ["-xzf", tarball, "-C", destination]);
  return join(destination, "package");
}

export async function makeWorkDirectory(prefix, parent) {
  const base = parent ? resolve(parent) : tmpdir();
  await mkdir(base, { recursive: true });
  return mkdtemp(join(base, `${prefix}-`));
}

/** Full pack pipeline: clean build, staging, npm tarball, extraction and inspection. */
export async function createCandidate(outDirectory, privateBuild = false) {
  const work = await makeWorkDirectory("zudo-editor-pack", outDirectory);
  const { staging, compiledFiles, manifest } = await buildStaging(work, privateBuild);
  const tarball = await packDirectory(staging, join(work, "tarball"));
  const extracted = await extractTarball(tarball, join(work, "extracted"));
  const { errors, report } = await inspectPackageDirectory(extracted, privateBuild);
  const metadata = packMetadata(staging);
  const entries = metadata.files.map((file) => ({ size: file.size, path: `package/${file.path}` }));
  const summary = {
    work,
    staging,
    tarball,
    sizeBytes: (await stat(tarball)).size,
    sha256: await sha256(tarball),
    unpackedBytes: metadata.unpackedSize,
    entries,
    compiledFiles,
    stagedManifest: manifest,
    inspection: { errors, ...report },
  };
  await writeFile(join(work, "pack-report.json"), `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}
