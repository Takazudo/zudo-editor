#!/usr/bin/env node
// Usage: node scripts/verify-pack.mjs [--out <directory>] [--only <consumers>] [--browser <browsers>]
//
// Heavy, explicit verification of the candidate: clean build, pack, inspect,
// packaging fault injection, isolated consumer installs from the same tarball,
// typechecks, Vite builds and a headless browser run (Chromium by default, WebKit with
// --browser webkit or chromium,webkit) of each built consumer. Every requested
// consumer x browser entry must pass; see verify-pack-lib.mjs for the matrix rules.
// Requires network access to the npm registry. Set ZUDO_EDITOR_CHROMIUM or
// ZUDO_EDITOR_WEBKIT to a browser executable when the installed Playwright revision is
// unavailable.
import { optionalBrowser } from "./optional-browser.mjs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { copyFile, cp, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, join, sep } from "node:path";
import {
  CODEMIRROR_PEERS,
  SINGLE_INSTALL_PACKAGES,
  createCandidate,
  extractTarball,
  inspectPackageDirectory,
  makeWorkDirectory,
  packageDirectory,
  packDirectory,
  repositoryDirectory,
  sanitizedEnv,
  sha256,
} from "./pack-lib.mjs";
import { USAGE, UsageError, createMatrix, executeMatrix, parseArguments, runBrowserEntry } from "./verify-pack-lib.mjs";

let options;
try {
  options = parseArguments(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof UsageError)) throw error;
  console.error(`verify-pack: ${error.message}\n${USAGE}`);
  process.exit(2);
}
if (options.help) {
  console.log(USAGE);
  process.exit(0);
}
const { consumers, browsers, tarball: existingTarball } = options;
const fixturesDirectory = join(packageDirectory, "fixtures");
const failures = [];
const log = (message) => console.log(`verify-pack: ${message}`);

function exec(command, commandArgs, cwd, { expectFailure = false, env } = {}) {
  const started = Date.now();
  const result = spawnSync(command, commandArgs, {
    cwd,
    env: env ?? sanitizedEnv({ CI: "1" }),
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  const record = { stdout: result.stdout, command: [command, ...commandArgs].join(" "), cwd, status: result.status, ms: Date.now() - started, output };
  if (!expectFailure && result.status !== 0) {
    throw new Error(`${record.command} failed in ${cwd} (exit ${result.status}):\n${output.slice(-4000)}`);
  }
  return record;
}

async function step(label, body, outcomes) {
  const started = Date.now();
  try {
    const value = await body();
    log(`PASS ${label} (${Date.now() - started} ms)`);
    outcomes?.push({ label, ok: true, ms: Date.now() - started });
    return value;
  } catch (error) {
    failures.push({ label, message: error.message });
    outcomes?.push({ label, ok: false, ms: Date.now() - started, message: error.message });
    log(`FAIL ${label}\n${error.message}`);
    return undefined;
  }
}

function assertOutsideRepository(directory) {
  const real = realpathSync(directory);
  if (real === repositoryDirectory || real.startsWith(repositoryDirectory + sep)) {
    throw new Error(`consumer root ${real} is inside the repository; use an --out directory outside ${repositoryDirectory}`);
  }
  for (let current = dirname(real); current !== dirname(current); current = dirname(current)) {
    for (const marker of ["package.json", "pnpm-workspace.yaml", "node_modules"]) {
      if (existsSync(join(current, marker))) throw new Error(`${join(current, marker)} above the consumer root could leak resolution`);
    }
  }
}

function pnpmSettings(name) {
  // pnpm 12 reads settings from pnpm-workspace.yaml; pnpm 11 still honors .npmrc.
  return {
    workspace: [
      "autoInstallPeers: false",
      "strictPeerDependencies: true",
      "linkWorkspacePackages: false",
      "dedupePeerDependents: true",
      "allowBuilds:",
      "  esbuild: true",
      "onlyBuiltDependencies:",
      "  - esbuild",
      "",
    ].join("\n"),
    npmrc: ["auto-install-peers=false", "strict-peer-dependencies=true", "link-workspace-packages=false", ""].join("\n"),
    name,
  };
}

async function writeConsumerManifest(root, fixture, tarball, dependencies = fixture.dependencies) {
  const manifest = {
    name: `zudo-editor-${fixture.name}-fixture`,
    private: true,
    type: "module",
    packageManager: fixture.packageManager,
    dependencies: { "@takazudo/zudo-editor": `file:${tarball}`, ...dependencies },
    devDependencies: fixture.devDependencies,
  };
  const settings = pnpmSettings(fixture.name);
  await writeFile(join(root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(join(root, "pnpm-workspace.yaml"), settings.workspace);
  await writeFile(join(root, ".npmrc"), settings.npmrc);
  return manifest;
}

function pnpm(fixture, pnpmArgs, cwd, options) {
  const version = fixture.packageManager.replace(/^pnpm@/, "");
  return exec("npx", ["--yes", `pnpm@${version}`, ...pnpmArgs], cwd, options);
}

const installArgs = [
  "install",
  "--no-frozen-lockfile",
  "--config.auto-install-peers=false",
  "--config.strict-peer-dependencies=true",
  "--config.link-workspace-packages=false",
];

async function loadFixture(name) {
  return JSON.parse(await readFile(join(fixturesDirectory, name, "fixture.json"), "utf8"));
}

function packageDirectoriesInStore(root) {
  const store = join(root, "node_modules/.pnpm");
  return readdir(store).then((entries) =>
    Object.fromEntries(SINGLE_INSTALL_PACKAGES.map((name) => [name, entries.filter((entry) => entry.startsWith(`${name.replace("/", "+")}@`))])),
  );
}

function bundleCopies(moduleIds) {
  const copies = {};
  for (const name of [...SINGLE_INSTALL_PACKAGES, "@takazudo/zudo-editor"]) {
    const marker = `/node_modules/${name}/`;
    copies[name] = [...new Set(moduleIds.filter((id) => id.includes(marker)).map((id) => id.slice(0, id.lastIndexOf(marker) + marker.length)))];
  }
  return copies;
}

const contentTypes = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };

async function serve(directory) {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    const file = join(directory, path === "/" ? "index.html" : path);
    if (!file.startsWith(directory) || !existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": contentTypes[extname(file)] ?? "application/octet-stream" });
    response.end(await readFile(file));
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

async function launchBrowser(name) {
  const playwright = await import("@playwright/test");
  const executablePath = process.env[`ZUDO_EDITOR_${name.toUpperCase()}`] || undefined;
  return playwright[name].launch({ executablePath });
}

/** Installs, checks, typechecks and builds one consumer once; every browser reuses the build. */
async function prepareConsumer(name, tarball, work) {
  const fixture = await loadFixture(name);
  const root = await makeWorkDirectory(`consumer-${name}`, work);
  assertOutsideRepository(root);
  const evidence = join(work, "evidence", name);
  await mkdir(evidence, { recursive: true });
  const steps = [];
  const result = { name, root, fixture: { packageManager: fixture.packageManager, ...fixture.dependencies, ...fixture.devDependencies }, steps, browsers: {} };
  const prepared = (ready, reason) => ({ ready, reason, failedSteps: steps.filter((entry) => !entry.ok).map((entry) => entry.label), result, root, evidence });

  await cp(join(fixturesDirectory, name), root, {
    recursive: true,
    filter: (path) => !/(^|[\\/])(fixture\.json|node_modules|dist)$/.test(path),
  });
  await cp(join(fixturesDirectory, "shared"), join(root, "shared"), { recursive: true });
  await copyFile(tarball, join(root, "editor.tgz"));
  await writeConsumerManifest(root, fixture, "editor.tgz");
  const lockPath = join(root, "pnpm-lock.yaml");
  const lock = await readFile(lockPath, "utf8");
  const local = /sha512-[A-Za-z0-9+/=]+(?=, tarball: file:editor\.tgz})/g;
  if (lock.match(local)?.length !== 1) throw new Error("Expected exactly one local archive integrity");
  const source = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"));
  if (!lock.includes("tarball: file:editor.tgz}\n    version: " + source.version + "\n")) {
    throw new Error("Local archive version in fixture lock does not match source");
  }
  const integrity = createHash("sha512").update(await readFile(tarball)).digest("base64");
  await writeFile(lockPath, lock.replace(local, "sha512-" + integrity));


  const installed = await step(`${name}: isolated install from the tarball`, async () => {
    const actual = pnpm(fixture, ["--version"], root).stdout.trim();
    if ("pnpm@" + actual !== fixture.packageManager) throw new Error("Unexpected pnpm: " + actual);
    const install = pnpm(fixture, ["install", "--frozen-lockfile"], root);
    await writeFile(join(evidence, "install.log"), install.output);
    const list = pnpm(fixture, ["list", "--depth", "Infinity", "--json"], root);
    await writeFile(join(evidence, "dependency-graph.json"), JSON.stringify(JSON.parse(list.stdout), null, 2));
    result.install = { ms: install.ms, pnpm: actual };
    if (!existsSync(join(root, "node_modules/@takazudo/zudo-editor/package.json"))) throw new Error("the tarball package is not installed");
    return true;
  }, steps);
  if (!installed) {
    failures.push({ label: `${name}: remaining consumer steps`, message: "skipped because the install failed" });
    log(`SKIP ${name}: remaining steps depend on the install`);
    return prepared(false, "the isolated install failed");
  }

  await step(`${name}: one CodeMirror copy per package in the dependency graph`, async () => {
    const store = await packageDirectoriesInStore(root);
    result.store = store;
    for (const [peer, directories] of Object.entries(store)) {
      if (directories.length !== 1) throw new Error(`${peer} is installed ${directories.length} times: ${directories.join(", ")}`);
    }
  }, steps);

  await step(`${name}: public exports resolve and private paths are rejected`, async () => {
    const check = exec(process.execPath, ["shared/resolve-check.mjs", repositoryDirectory, ...CODEMIRROR_PEERS], root, { expectFailure: true });
    await writeFile(join(evidence, "resolve-check.json"), check.output);
    const parsed = JSON.parse(check.output);
    result.resolution = parsed.report;
    const installed = parsed.report.manifest;
    if (installed.private !== source.private || installed.version !== source.version || installed.license !== source.license) {
      throw new Error("Installed candidate metadata differs from source");
    }
    if (check.status !== 0) throw new Error(parsed.errors.join("\n"));
  }, steps);

  await step(`${name}: typecheck with skipLibCheck disabled`, async () => {
    const tsc = ["node_modules/typescript/bin/tsc"];
    const bundler = exec(process.execPath, [...tsc, "-p", "tsconfig.json"], root);
    const nodenext = exec(process.execPath, [...tsc, "-p", "shared/tsconfig.nodenext.json"], root);
    result.typescript = exec(process.execPath, [...tsc, "--version"], root).output.trim();
    await writeFile(join(evidence, "typecheck.log"), bundler.output + nodenext.output);
  }, steps);

  await step(`${name}: importing the private adapter fails to typecheck`, async () => {
    const negative = exec(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "shared/tsconfig.private.json"], root, { expectFailure: true });
    await writeFile(join(evidence, "private-import.log"), negative.output);
    if (negative.status === 0 || !["codemirror", "dist/internal/index.js"].every(path =>
      negative.output.split("\n").some(line => line.includes("TS2307") && line.includes("@takazudo/zudo-editor/" + path)))) {
      throw new Error(`expected TS2307 for both private imports, got exit ${negative.status}:\n${negative.output}`);
    }
  }, steps);

  await step(`${name}: Vite production build bundles one CodeMirror copy`, async () => {
    const build = exec(process.execPath, ["node_modules/vite/bin/vite.js", "build"], root);
    await writeFile(join(evidence, "vite-build.log"), build.output);
    const moduleIds = JSON.parse(await readFile(join(root, "dist/module-report.json"), "utf8"));
    const copies = bundleCopies(moduleIds);
    result.bundle = { vite: exec(process.execPath, ["node_modules/vite/bin/vite.js", "--version"], root).output.trim(), modules: moduleIds.length, copies };
    await writeFile(join(evidence, "bundle-modules.json"), JSON.stringify(moduleIds, null, 2));
    for (const [packageName, roots] of Object.entries(copies)) {
      if (roots.length !== 1) throw new Error(`${packageName} appears ${roots.length} times in the bundle: ${roots.join(", ")}`);
      if (roots[0].startsWith(repositoryDirectory)) throw new Error(`${packageName} was bundled from the repository: ${roots[0]}`);
    }
  }, steps);

  if (!existsSync(join(root, "dist/index.html"))) return prepared(false, "no built consumer to run");
  return prepared(true);
}

/** One consumer x browser entry with its own evidence directory. */
async function runConsumerInBrowser(name, browserName, prepared, candidate) {
  const { root, evidence, result } = prepared;
  const directory = join(evidence, browserName);
  await mkdir(directory, { recursive: true });
  const entry = { consumer: name, browserName };
  let error;
  try {
    await runBrowserEntry({ browserName, dist: join(root, "dist"), serve, launch: launchBrowser, screenshotPath: join(directory, "screenshot.png"), entry });
  } catch (caught) {
    error = caught;
  }
  const failed = entry.checks.filter((check) => !check.ok);
  const passed = entry.checks.length - failed.length;
  const browserLabel = entry.browser ? `${entry.browser.name} ${entry.browser.version}` : browserName;
  const evidenceRecord = {
    consumer: name,
    archive: { source: candidate.source, path: candidate.tarball, sha256: candidate.sha256, sizeBytes: candidate.sizeBytes },
    browser: entry.browser ?? { name: browserName, version: null },
    platform: entry.platform,
    url: entry.url,
    consumerSteps: result.steps,
    resolvedPackages: result.resolution,
    store: result.store,
    typescript: result.typescript,
    bundle: result.bundle && { vite: result.bundle.vite, modules: result.bundle.modules, copies: result.bundle.copies },
    dependencyGraph: "dependency-graph.json",
    checks: entry.checks,
    failedChecks: failed,
    consoleErrors: entry.consoleErrors,
    screenshot: entry.screenshot ?? null,
    error: error && { name: error.name, message: error.message, cleanupErrors: error.cleanupErrors?.map((cleanup) => cleanup.message) },
  };
  if (existsSync(join(evidence, "dependency-graph.json"))) await copyFile(join(evidence, "dependency-graph.json"), join(directory, "dependency-graph.json"));
  await writeFile(join(directory, "console-errors.json"), `${JSON.stringify(entry.consoleErrors, null, 2)}\n`);
  await writeFile(join(directory, "browser-checks.json"), `${JSON.stringify(entry.checks, null, 2)}\n`);
  await writeFile(join(directory, "evidence.json"), `${JSON.stringify(evidenceRecord, null, 2)}\n`);
  result.browsers[browserName] = { browser: browserLabel, passed, total: entry.checks.length, evidence: directory, error: evidenceRecord.error?.message };
  const label = `${name} x ${browserName}: built consumer passes in headless ${browserLabel}`;
  log(`${name} x ${browserName}: ${passed}/${entry.checks.length} browser checks passed in ${browserLabel}`);
  if (error) {
    failures.push({ label, message: error.message });
    log(`FAIL ${label}\n${error.message}`);
    return { ok: false, reason: error.message, passed, total: entry.checks.length };
  }
  log(`PASS ${label}`);
  return { ok: true, passed, total: entry.checks.length };
}

const errorLine = (output) => output.split("\n").find((line) => /^\w*Error \[ERR_/.test(line)) ?? output.trim().split("\n").at(-1);

async function packagingFaults(candidate, work) {
  const faults = {};
  const root = await makeWorkDirectory("faults", work);
  const brokenStaging = join(root, "broken/package");
  await cp(candidate.staging, brokenStaging, { recursive: true });
  const manifestPath = join(brokenStaging, "package.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.exports["./document"].default = "./dist/missing.js";
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const brokenTarball = await packDirectory(brokenStaging, join(root, "broken/tarball"));

  await step("fault: inspector names a broken export target", async () => {
    const { errors } = await inspectPackageDirectory(await extractTarball(brokenTarball, join(root, "broken/extracted")));
    faults.inspector = errors;
    if (!errors.some((error) => error.includes('export "./document" points to "./dist/missing.js"'))) {
      throw new Error(`inspector did not report the broken target: ${JSON.stringify(errors)}`);
    }
  });

  const npmProject = async (directory, tgz) => {
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "package.json"), JSON.stringify({ name: "fault-probe", private: true, type: "module" }));
    exec("npm", ["install", tgz, "--no-package-lock", "--ignore-scripts", "--legacy-peer-deps", "--no-audit", "--no-fund"], directory);
  };
  const importIn = (directory, spec) =>
    exec(process.execPath, ["--input-type=module", "-e", `const m = await import(${JSON.stringify(spec)}); console.log(Object.keys(m).join(","));`], directory, {
      expectFailure: true,
    });

  await step("fault: a broken export target fails at import with the missing path", async () => {
    const directory = join(root, "broken-runtime");
    await npmProject(directory, brokenTarball);
    const probe = importIn(directory, "@takazudo/zudo-editor/document");
    faults.brokenRuntime = errorLine(probe.output);
    if (probe.status === 0 || !/ERR_MODULE_NOT_FOUND/.test(probe.output) || !probe.output.includes("missing.js")) {
      throw new Error(`expected ERR_MODULE_NOT_FOUND naming missing.js, got exit ${probe.status}:\n${probe.output}`);
    }
  });

  await step("fault: without peers the document entry works and the root entry names the missing peer", async () => {
    const directory = join(root, "no-peers");
    await npmProject(directory, candidate.tarball);
    const documentEntry = importIn(directory, "@takazudo/zudo-editor/document");
    const rootEntry = importIn(directory, "@takazudo/zudo-editor");
    faults.noPeers = { document: documentEntry.output.trim(), root: errorLine(rootEntry.output) };
    if (documentEntry.status !== 0 || documentEntry.output.trim() !== "computeMinimalContentChange") {
      throw new Error(`document entry should load without CodeMirror:\n${documentEntry.output}`);
    }
    if (rootEntry.status === 0 || !/ERR_MODULE_NOT_FOUND/.test(rootEntry.output) || !/@codemirror\//.test(rootEntry.output)) {
      throw new Error(`root entry should fail naming a CodeMirror peer:\n${rootEntry.output}`);
    }
  });

  await step("fault: strict install rejects a missing required peer", async () => {
    const fixture = await loadFixture("doc-cloud");
    const directory = await makeWorkDirectory("missing-peer", root);
    assertOutsideRepository(directory);
    const { "@codemirror/commands": _omitted, ...dependencies } = fixture.dependencies;
    await writeConsumerManifest(directory, fixture, candidate.tarball, dependencies);
    const install = pnpm(fixture, installArgs, directory, { expectFailure: true });
    await writeFile(join(root, "missing-peer-install.log"), install.output);
    faults.missingPeer = install.output.split("\n").filter((line) => line.includes("@codemirror/commands") || /ERR_PNPM/.test(line)).slice(0, 6);
    if (install.status === 0 || !/ERR_PNPM_PEER_DEP_ISSUES/.test(install.output) || !install.output.includes("@codemirror/commands")) {
      throw new Error(`expected the strict install to fail naming @codemirror/commands, got exit ${install.status}:\n${install.output.slice(-3000)}`);
    }
  });
  return faults;
}

const started = new Date();
const work = await makeWorkDirectory("zudo-editor-verify", options.out);
log(`work directory ${work}`);
assertOutsideRepository(work);
/** An archive built elsewhere: extracted and inspected here, never rebuilt. */
async function existingCandidate(tarball, parent) {
  const directory = await makeWorkDirectory("zudo-editor-existing", parent);
  const extracted = await extractTarball(tarball, join(directory, "extracted"));
  const { errors, report } = await inspectPackageDirectory(extracted);
  const summary = { source: "existing", work: directory, tarball, staging: extracted, sizeBytes: (await stat(tarball)).size, sha256: await sha256(tarball), inspection: { errors, ...report } };
  await writeFile(join(directory, "pack-report.json"), `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}

const candidateLabel = existingTarball ? `inspect the existing archive ${existingTarball}` : "clean build, pack and inspect";
const candidate = await step(candidateLabel, async () => {
  const summary = existingTarball ? await existingCandidate(existingTarball, work) : { source: "packed", ...(await createCandidate(work)) };
  if (summary.inspection.errors.length) throw new Error(summary.inspection.errors.join("\n"));
  if (!existingTarball) {
    const repeat = await createCandidate(work);
    if (repeat.sha256 !== summary.sha256) throw new Error("Clean archive builds differ");
  }
  log(`tarball ${summary.tarball} ${summary.sizeBytes} bytes sha256 ${summary.sha256}`);
  return summary;
});

const matrix = createMatrix(consumers, browsers);
log(`requested matrix: ${matrix.requested.map(({ consumer, browser }) => `${consumer} x ${browser}`).join(", ")}`);
const report = { started: started.toISOString(), node: process.version, work, request: { consumers, browsers, tarball: existingTarball ?? null }, candidate: candidate && { ...candidate, inspection: { errors: candidate.inspection.errors } }, consumers: [], faults: undefined };
if (candidate) {
  if (browsers.includes("chromium")) {
    await step("optional tools in Chromium", () => optionalBrowser(candidate.tarball, join(work, "optional")));
  }
  report.faults = await packagingFaults(candidate, work);
  await executeMatrix({
    matrix,
    consumers,
    browsers,
    prepare: async (name) => {
      const prepared = await prepareConsumer(name, candidate.tarball, work);
      report.consumers.push(prepared.result);
      return prepared;
    },
    runEntry: (name, browserName, prepared) => runConsumerInBrowser(name, browserName, prepared, candidate),
  });
}
const verdict = matrix.assess();
report.finished = new Date().toISOString();
report.archive = candidate && { source: candidate.source, sha256: candidate.sha256, sizeBytes: candidate.sizeBytes, tarball: candidate.tarball };
report.matrix = { ok: verdict.ok, failures: verdict.failures, entries: verdict.entries };
report.failures = failures;
report.ok = verdict.ok && failures.length === 0;
await writeFile(join(work, "verify-report.json"), `${JSON.stringify(report, null, 2)}\n`);
log(`report ${join(work, "verify-report.json")}`);
for (const entry of verdict.entries) {
  log(`matrix ${entry.consumer} x ${entry.browser}: ${entry.status}${entry.total !== undefined ? ` (${entry.passed}/${entry.total} browser checks)` : ""}${entry.reason ? ` - ${entry.reason.split("\n")[0]}` : ""}`);
}
if (!report.ok) {
  if (failures.length) log(`${failures.length} step(s) failed: ${failures.map((failure) => failure.label).join("; ")}`);
  if (!verdict.ok) log(`matrix incomplete or failing:\n  ${verdict.failures.map((line) => line.split("\n")[0]).join("\n  ")}`);
  process.exit(1);
}
log(`all ${verdict.entries.length} requested entries passed from one tarball (sha256 ${candidate.sha256}, ${candidate.sizeBytes} bytes): ${verdict.entries.map((entry) => `${entry.consumer} x ${entry.browser}`).join(", ")}`)
