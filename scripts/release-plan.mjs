import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { hash, releasable } from "./release-gates.mjs";

function parts(version) {
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  const numbers = version.split(".").map(Number);
  assert.ok(numbers.every(Number.isSafeInteger));
  return numbers;
}

export function nextVersion(base, choice) {
  const before = parts(base);
  const index = ["major", "minor", "patch"].indexOf(choice);
  const version = index < 0 ? choice :
    before.map((n, i) => i < index ? n : i === index ? n + 1 : 0).join(".");
  const after = parts(version);
  const first = after.findIndex((n, i) => n !== before[i]);
  assert.ok(first >= 0 && after[first] > before[first], "version must increase");
  return version;
}

export function notes(text, base, version, simulation) {
  const sections = text.split(/^## /m);
  assert.equal(sections[1]?.split("\n")[0], "Unreleased");
  assert.equal(sections[2]?.split(/\s/)[0], base, "unexpected latest changelog version");
  assert.ok(!sections.some(section => section.split(/\s/)[0] === version), "already prepared");
  const body = sections[1].slice("Unreleased".length).trim();
  assert.ok(body || simulation, "write reviewed Unreleased notes first");
  sections[1] = `Unreleased\n\n## ${version}\n\n${body || "- Disposable CI rehearsal only."}\n\n`;
  return sections.join("## ");
}

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
const read = path => readFileSync(path, "utf8");

export function validate(head, revision, current, base) {
  assert.match(revision, /^[a-f0-9]{40}$/);
  assert.equal(revision, head, "stale revision");
  assert.equal(base, current, "unexpected base version");
}

function apply(root, base, version, simulation) {
  const manifest = join(root, "package.json");
  const pkg = JSON.parse(read(manifest));
  releasable(pkg, base);
  const log = join(root, "CHANGELOG.md");
  const edits = new Map([
    [manifest, read(manifest).replace(`"version": "${base}"`, `"version": "${version}"`)],
    [log, notes(read(log), base, version, simulation)],
  ]);
  for (const host of ["composer", "doc-cloud"]) {
    const file = join(root, "fixtures", host, "pnpm-lock.yaml");
    const marker = v => `tarball: file:editor.tgz}\n    version: ${v}\n`;
    const chunks = read(file).split(marker(base));
    assert.equal(chunks.length, 2, "unexpected local tarball entry");
    edits.set(file, chunks.join(marker(version)));
  }
  releasable(JSON.parse(edits.get(manifest)), version);
  for (const [file, content] of edits) writeFileSync(file, content);
  git(root, "diff", "--check");
  const patch = git(root, "diff", "--no-color", "--no-ext-diff", "--abbrev=12");
  console.log(patch);
  console.log("patch SHA256", hash(patch));
  return patch;
}

function main([mode, revision, base, choice, ...extra]) {
  const head = git(".", "rev-parse", "HEAD").trim();
  const current = JSON.parse(read("package.json")).version;
  const branch = git(".", "branch", "--show-current").trim();
  const status = () => git(".", "status", "--porcelain=v1", "-uall");
  if (mode === "status") return console.log({ branch, head, current, clean: !status() });
  assert.ok(["prepare", "rehearse", "propose"].includes(mode) && !extra.length);
  validate(head, revision, current, base);
  assert.equal(status(), "", "dirty checkout");
  const version = nextVersion(base, choice);
  console.log(mode, head, base, "->", version);
  if (mode === "prepare") {
    assert.ok(branch && !["main", "develop"].includes(branch) && !process.env.CI, "use a local topic branch");
    return apply(".", base, version, false);
  }

  const dir = mkdtempSync(join(tmpdir(), "editor-bump-"));
  try {
    const root = join(dir, "source");
    git(".", "clone", "--quiet", "--local", "--no-hardlinks", ".", root);
    assert.equal(git(root, "rev-parse", "HEAD").trim(), head);
    symlinkSync(resolve("node_modules"), join(root, "node_modules"), "dir");
    const patch = apply(root, base, version, mode === "rehearse");
    const out = join(dir, "reports");
    execFileSync(process.execPath, ["scripts/verify-pack.mjs", "--out", out], { cwd: root, stdio: "inherit" });
    const [run] = readdirSync(out);
    const report = JSON.parse(read(join(out, run, "verify-report.json")));
    assert.ok(report.ok && report.matrix.ok && report.matrix.entries.length === 2);
    const { tarball, sha256, sizeBytes } = report.archive;
    const bytes = readFileSync(tarball);
    assert.equal(hash(bytes), sha256);
    assert.equal(bytes.length, sizeBytes);
    const packed = JSON.parse(execFileSync("tar", ["-xOf", tarball, "package/package.json"]));
    releasable(packed, version);
    if (process.env.GITHUB_ACTIONS) {
      writeFileSync(join(process.env.RUNNER_TEMP, "proposal.patch"), patch, { flag: "wx" });
    }
    console.log("Simulation verified", head, packed.name, packed.version, sizeBytes, "bytes SHA256", sha256);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    assert.equal(status(), "");
  }
}

if (import.meta.main) main(process.argv.slice(2));
