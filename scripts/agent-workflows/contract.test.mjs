import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { check, skills } from "./check.mjs";
import { inventory, nativeAudit, run } from "./resolve-bumps.mjs";
import { next } from "./round.mjs";

const read = path => readFileSync(path, "utf8");
function temporary(t) {
  const root = mkdtempSync(join(tmpdir(), "editor-contract-"));
  t.after(() => rmSync(root, { recursive: true }));
  return root;
}

test("ordinary scoped imports and standalone entries are deterministic", t => {
  check(".");
  const root = temporary(t);
  for (const path of [".agents", "AGENTS.md", "CLAUDE.md", "doc/AGENTS.md", "doc/CLAUDE.md"]) {
    cpSync(path, join(root, path), { recursive: true });
  }
  check(root, true);
  check(root, true);
  check(root);
  for (const name of [...skills, "l-make-release"]) {
    for (const client of [".claude", ".grok"]) {
      const file = join(root, client, "skills", name, "SKILL.md");
      const entry = read(file);
      assert.match(entry, /\$ARGUMENTS/);
      writeFileSync(file, "stale");
      assert.throws(() => check(root));
      writeFileSync(file, entry);
    }
  }
  for (const path of ["CLAUDE.md", "doc/CLAUDE.md"]) {
    const file = join(root, path);
    for (const bad of ["@CLAUDE.md", read("AGENTS.md"), "@missing.md"]) {
      writeFileSync(file, bad);
      assert.throws(() => check(root));
    }
    writeFileSync(file, "@AGENTS.md\n");
  }
  rmSync(join(root, ".agents/skills/l-release/SKILL.md"));
  assert.throws(() => check(root));
  assert.deepEqual(JSON.parse(read("package.json")).files, ["dist", "README.md", "LICENSE"]);
  assert.doesNotMatch(read("doc/zfb.config.ts"), /docSources|AGENTS\.md|CLAUDE\.md/);
});

const data = (latest, ...versions) => ({
  "dist-tags": { latest, next: "2.0.0-next.9" },
  versions: Object.fromEntries([latest, ...versions].map(v => [v, {}])),
});
const stable = data("1.2.0", "2.0.0-next.9", "2.0.0-next.10");
function fixture(t) {
  const root = temporary(t);
  for (const folder of [".", "doc", "fixtures", "nested"]) {
    const dir = join(root, folder);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "pnpm-lock.yaml"), "original");
    writeFileSync(join(dir, "package.json"), JSON.stringify({
      dependencies: { "@takazudo/a": "^1.0.0", "@takazudo/b": "~2.0.0-next.9",
        "@takazudo/c": "workspace:*", "@takazudo/d": "npm:other@1", "@takazudo/e": "catalog:",
        "@takazudo/f": "latest" },
      peerDependencies: { "@takazudo/a": "1.0.0" },
    }));
  }
  mkdirSync(join(root, "nested/.git"));
  symlinkSync(join(root, "doc"), join(root, "linked"));
  writeFileSync(join(root, "pnpm-workspace.yaml"), "catalog:\n");
  writeFileSync(join(root, "ZUDO_DEPS_PINS.md"), "original");
  return root;
}

test("one composite scan and lookup per name, dry-run defeats apply", async t => {
  const root = fixture(t);
  const before = read(join(root, "package.json"));
  let scans = 0, resolutions = 0;
  const plan = await run(root, ["--composite", "--json", "--apply", "--dry-run"], {
    scan(dir) { scans++; return inventory(dir); },
    resolve() { resolutions++; return stable; },
    audit: dir => nativeAudit(dir, () => ({ status: 1, stdout: '{"metadata":{"vulnerabilities":{"high":1}}}' })),
  });
  assert.equal(scans, 1);
  assert.equal(resolutions, 2);
  assert.deepEqual(plan.roots.sort(), [".", "doc"]);
  assert.equal(plan.changes.length, 4);
  assert(plan.review.some(r => r.key === "catalog"));
  assert(plan.review.some(r => r.section === "peerDependencies"));
  assert(plan.changes.some(c => c.next === "^1.2.0"));
  assert(plan.changes.some(c => c.next === "~2.0.0-next.10" && c.reason.includes("stale")));
  for (const dir of plan.roots) {
    assert.equal(plan.reports[dir].state, "advisories");
    const after = nativeAudit(dir, () => ({ status: 0, stdout: '{"metadata":{"vulnerabilities":{"high":0}}}' }));
    assert.equal(after.state, "clean");
    assert.equal(nativeAudit(dir, () => ({ status: 1, stdout: '{"error":"auth"}' })).state, "error");
    assert.equal(read(join(root, dir, "package.json")), before);
    assert.equal(read(join(root, dir, "pnpm-lock.yaml")), "original");
  }
  assert.equal(read(join(root, "ZUDO_DEPS_PINS.md")), "original");
});

test("explicit review, exact filter, graduation and failure before writes", async t => {
  const root = fixture(t);
  const old = read(join(root, "package.json"));
  const opts = { resolve: () => stable };
  const plan = await run(root, ["@takazudo/a"], opts);
  assert.equal(plan.changes.length, 2);
  const apply = ["--apply", "--review=" + plan.digest];
  await assert.rejects(run(root, apply, { resolve(name) {
    if (name.endsWith("/b")) throw Error("offline");
    return stable;
  }}), /offline/);
  const grad = await run(root, ["@takazudo/b"], { resolve: () => data("2.0.0") });
  assert.match(grad.changes[0].hold, /graduation/);
  assert.equal(read(join(root, "package.json")), old);
  await run(root, [...apply, "@takazudo/a"], opts);
  assert.equal(JSON.parse(read(join(root, "package.json"))).dependencies["@takazudo/a"], "^1.2.0");
  assert.equal(read(join(root, "fixtures/package.json")), old);
});

test("effective settings and workflow routing", () => {
  for (const dir of ["", "doc/"]) {
    const settings = read(dir + "pnpm-workspace.yaml");
    const age = Number(settings.match(/^minimumReleaseAge: (\d+)$/m)[1]);
    assert.equal(age, 1440);
    assert.equal(settings.split("minimumReleaseAgeExclude:")[1].trim(), "- '@takazudo/*'");
    const allowed = (name, hours) => name.startsWith("@takazudo/") || hours * 60 >= age;
    assert(allowed("@takazudo/new", 1));
    assert(!allowed("@other/new", 1));
    assert(!allowed("create-new", 1));
    assert(allowed("normal", 25));
  }
  const workflow = name => read(".github/workflows/" + name + ".yml");
  const ci = workflow("ci"), docs = workflow("docs"), publish = workflow("publish-zudo-editor");
  for (const [file, job] of [[ci, "verify"], [docs, "validate"]]) {
    assert(file.includes("  pull_request:\n  push:\n    branches: [main]"));
    assert(file.includes("jobs:\n  " + job + ":\n    runs-on: ubuntu-24.04"));
  }
  assert.match(ci, /if: github.event_name == 'pull_request'\n +run:[^]*release-plan.mjs rehearse/);
  assert.match(docs, /github.ref == 'refs\/heads\/main' &&\s+vars.CF_WORKERS_DEPLOY/);
  assert.match(publish, /on:\n  workflow_dispatch:/);
  assert.doesNotMatch(publish, /^  (push|pull_request):/m);
  assert.match(publish, /github.ref == 'refs\/heads\/main' && github.sha == inputs.revision/);
  assert.match(publish, /group: zudo-editor-submission\n  cancel-in-progress: false/);
});

test("frozen release, bot changes, serialization and interrupted delivery", () => {
  const round = {
    kind: "release", target: "main", authorized: true, prepared: true,
    head: "pr", base: "before", frozenDevelop: "included", currentDevelop: "later",
    evidence: { head: "pr", base: "before", audit: "success", verify: "success",
      validate: "success", rehearsal: "success" },
    accepted: "merged", currentMain: "merged", pushVerify: "success", pushValidate: "success",
    deliveries: ["first", "second"].map(name => ({
      name, state: "absent", version: "1.0.0", dryRunSha: "merged", digest: "verified",
    })),
  };
  const writes = [];
  function fakeWriter(snapshot) {
    const result = next(snapshot);
    if (result.destination) {
      snapshot.active = true;
      writes.push(result.destination);
    }
    return result;
  }
  assert.deepEqual(next({ ...round, prepared: false }), { mergeInto: "before", include: "included" });
  for (const kind of ["sync", "feature"]) fakeWriter({ ...round, target: "develop", kind });
  for (const field of ["rehearsal", "verify", "validate"]) {
    fakeWriter({ ...round, evidence: { ...round.evidence, [field]: "skipped" } });
  }
  fakeWriter({ ...round, head: "bot" });
  fakeWriter({ ...round, base: "new" });
  fakeWriter(round);
  assert.equal(fakeWriter(round), "resume existing operator");
  round.active = false;
  round.deliveries[0].state = "verified";
  round.deliveries[1].state = "unknown";
  assert.equal(fakeWriter(round), "hold");
  round.deliveries[1].state = "absent";
  fakeWriter(round);
  assert.deepEqual(writes, ["first", "second"]);
  round.deliveries[1].state = "verified";
  assert.equal(next({ ...round, active: false }), "sync only");
});
