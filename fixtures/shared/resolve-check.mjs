// Runs with Node inside an installed consumer root. Proves which files the public
// exports resolve to, that private paths are rejected, and that the package and the
// consumer resolve the same CodeMirror package directories.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const [repository, ...peers] = process.argv.slice(2);
const root = realpathSync(process.cwd());
const errors = [];
const report = { root, exports: {}, rejected: {}, peers: {} };

const inside = (path, base) => path === base || path.startsWith(base + sep);
const resolveFile = (spec) => realpathSync(fileURLToPath(import.meta.resolve(spec)));

function packageRoot(file, name) {
  let directory = dirname(file);
  while (directory !== dirname(directory)) {
    const manifest = join(directory, "package.json");
    if (existsSync(manifest) && JSON.parse(readFileSync(manifest, "utf8")).name === name) return directory;
    directory = dirname(directory);
  }
  throw new Error(`no package root for ${name} above ${file}`);
}

if (process.env.NODE_PATH) errors.push(`NODE_PATH is set (${process.env.NODE_PATH})`);

for (const [subpath, file] of [["@takazudo/zudo-editor", "dist/index.js"], ["@takazudo/zudo-editor/document", "dist/document.js"]]) {
  try {
    const resolved = resolveFile(subpath);
    report.exports[subpath] = resolved;
    if (!resolved.endsWith(`/@takazudo/zudo-editor/${file}`)) errors.push(`${subpath} resolved to ${resolved}`);
    if (!inside(resolved, root)) errors.push(`${subpath} resolved outside the consumer root: ${resolved}`);
    if (inside(resolved, repository)) errors.push(`${subpath} resolved into the repository: ${resolved}`);
  } catch (error) {
    errors.push(`${subpath} did not resolve: ${error.code ?? error.message}`);
  }
}

const require = createRequire(join(root, "package.json"));
const manifest = require("@takazudo/zudo-editor/package.json");
report.manifest = { private: manifest.private, version: manifest.version, exports: Object.keys(manifest.exports) };
if (manifest.private !== true) errors.push("installed manifest is not private");

for (const spec of [
  "@takazudo/zudo-editor/codemirror",
  "@takazudo/zudo-editor/internal",
  "@takazudo/zudo-editor/dist/internal/index.js",
  "@takazudo/zudo-editor/dist/codemirror.js",
  "@takazudo/zudo-editor/dist/index.js",
  "@takazudo/zudo-editor/src/index.ts",
]) {
  try {
    report.rejected[spec] = `resolved to ${resolveFile(spec)}`;
    errors.push(`${spec} must not resolve`);
  } catch (error) {
    report.rejected[spec] = error.code;
    if (error.code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") errors.push(`${spec} failed with ${error.code}, expected ERR_PACKAGE_PATH_NOT_EXPORTED`);
  }
}

const fromPackage = createRequire(report.exports["@takazudo/zudo-editor"] ?? join(root, "package.json"));
for (const name of peers) {
  try {
    const consumerRoot = packageRoot(require.resolve(name), name);
    const packageView = packageRoot(fromPackage.resolve(name), name);
    const version = JSON.parse(readFileSync(join(consumerRoot, "package.json"), "utf8")).version;
    report.peers[name] = { version, consumer: consumerRoot, package: packageView };
    if (consumerRoot !== packageView) errors.push(`${name}: the consumer loads ${consumerRoot} but the package loads ${packageView}`);
    if (!inside(consumerRoot, root) || inside(consumerRoot, repository)) errors.push(`${name} resolved outside the consumer root: ${consumerRoot}`);
  } catch (error) {
    errors.push(`${name}: ${error.message}`);
  }
}

const { computeMinimalContentChange } = await import("@takazudo/zudo-editor/document");
const change = computeMinimalContentChange("a😀b", "a😃b");
report.documentEntryInNode = change;
if (JSON.stringify(change) !== JSON.stringify({ from: 1, to: 3, insert: "😃" })) errors.push(`document entry returned ${JSON.stringify(change)}`);

console.log(JSON.stringify({ errors, report }, null, 2));
process.exitCode = errors.length ? 1 : 0;
