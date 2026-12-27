import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { check, skills } from "./check.mjs";
import { inventory, nativeAudit, run } from "./resolve-bumps.mjs";
import { claim, next } from "./round.mjs";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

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

function skillFixture(t) {
  const root = temporary(t);
  for (const path of [".agents", "AGENTS.md", "CLAUDE.md", "doc/AGENTS.md", "doc/CLAUDE.md"]) {
    cpSync(path, join(root, path), { recursive: true });
  }
  check(root, true);
  return root;
}

for (const client of [".codex", ".agents", ".claude", ".grok"]) {
  for (const kind of ["directory", "file", "loop", "external"]) {
    test(client + " rejects linked skill " + kind + " before traversal", t => {
      const root = skillFixture(t);
      const hidden = join(root, client, "skills/hidden");
      const source = join(root, ".agents/skills/l-release");
      const link = kind === "file" ? join(hidden, "SKILL.md") : hidden;
      mkdirSync(kind === "file" ? hidden : join(root, client, "skills"), { recursive: true });
      const target = { directory: source, file: join(source, "SKILL.md"),
        loop: hidden, external: temporary(t) }[kind];
      symlinkSync(target, link, kind === "file" ? "file" : "dir");
      for (const write of [false, true]) assert.throws(() => check(root, write), /symlink/);
    });
  }
}

for (const [style, declaration] of Object.entries({
  escapedKey: '"na\\u006de": l-release',
  escapedValue: 'name: "l-\\u0072elease"',
  folded: "name: >-\n  l-release",
  literal: "name: |-\n  l-release",
  flow: "{name: l-release, description: hidden}",
  merge: "<<: {name: l-release}",
  duplicate: "name: independent\nname: l-release",
  alias: "value: &id l-release\nname: *id",
})) {
  test("reject unsupported skill declaration " + style, t => {
    const root = skillFixture(t);
    const hidden = join(root, ".codex/skills/hidden");
    mkdirSync(hidden, { recursive: true });
    writeFileSync(join(hidden, "SKILL.md"), "---\n" + declaration + "\n---\n");
    assert.throws(() => check(root), /declaration|duplicate/);
  });
}

test("hidden declarations cannot duplicate managed names under any client", t => {
  const root = skillFixture(t);
  for (const client of [".codex", ".agents", ".claude", ".grok"]) {
    const dir = join(root, client, "skills/hidden");
    mkdirSync(dir, { recursive: true });
    const path = join(dir, "SKILL.md");
    writeFileSync(path, "---\nname: 'l-release'\n---\n");
    assert.throws(() => check(root), /duplicate/);
    const unrelated = "---\n# local\n'name': independent # ok\ndescription: >-\n  helper\nmetadata:\n  name: nested\n---\nname: l-release\n";
    writeFileSync(path, unrelated);
    check(root, true);
    assert.equal(read(path), unrelated);
  }
});

test("malformed dependency sections and coerced versions abort before lookup or writes", async t => {
  const root = fixture(t);
  const path = join(root, "doc/package.json"), original = read(join(root, "package.json"));
  for (const value of [{ "@takazudo/a": ["1.0.0"] }, null, [], "bad", { bad: 1 }, { bad: {} }]) {
    for (const key of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
      const raw = JSON.stringify({ [key]: value });
      writeFileSync(path, raw);
      await assert.rejects(run(root, ["--apply", "--review=" + "0".repeat(64)], {
        resolve() { assert.fail("unexpected resolution"); },
      }), /invalid dependency/);
      assert.equal(read(path), raw);
      assert.equal(read(join(root, "package.json")), original);
    }
  }
});

test("malformed advisory counts never signal clean", () => {
  for (const vulnerabilities of [{}, [], null, "0", { high: -1 }, { low: 1.2 }, { high: "0" },
    { high: null }, { bogus: 0 }, { low: 1, critical: false }]) {
    const stdout = JSON.stringify({ metadata: { vulnerabilities } });
    assert.equal(nativeAudit(".", () => ({ status: 0, stdout })).state, "error");
  }
});

function release() {
  const frozen = { head: "a".repeat(40), base: "b".repeat(40), frozenDevelop: "c".repeat(40) };
  const accepted = "d".repeat(40);
  const destinations = ["first", "second"].map(name => ({ name, version: "1.0.0" }));
  return {
    kind: "release", target: "main", authorized: true, prepared: true, ...frozen,
    currentDevelop: "e".repeat(40),
    approval: { ...frozen, approved: true, destinations },
    evidence: { ...frozen, audit: "success", verify: "success", validate: "success", rehearsal: "success" },
    accepted, merge: { ...frozen, revision: accepted }, currentMain: accepted,
    pushVerify: "success", pushValidate: "success", pushSha: accepted,
    deliveries: destinations.map(item => ({
      ...item, state: "absent", dryRunSha: accepted, digest: "f".repeat(64),
    })),
  };
}

test("contradictory, omitted or unknown destinations hold the whole round", () => {
  const round = release();
  const [first, second] = round.deliveries;
  for (const deliveries of [[{ ...first, state: "verified" }, first], [first], [],
    [first, { ...second, state: "unknown" }], [first, { ...second, version: "2.0.0" }],
    [first, { ...second, name: "" }], [first, null], [first, second, first]]) {
    assert.equal(next({ ...round, deliveries }), "hold");
  }
  round.approval.destinations[1].name = "first";
  assert.equal(next(round), "hold");
});

test("every approval, merge and check must match the frozen revision", () => {
  const round = release();
  for (const key of ["approval", "evidence", "merge"]) {
    for (const field of ["head", "base", "frozenDevelop"]) {
      assert.equal(next({ ...round, [key]: { ...round[key], [field]: "0".repeat(40) } }), "hold");
    }
  }
  for (const approved of [false, null, "yes"]) {
    assert.equal(next({ ...round, approval: { ...round.approval, approved } }), "hold");
  }
  for (const field of ["rehearsal", "verify", "validate", "audit"]) {
    assert.equal(next({ ...round, evidence: { ...round.evidence, [field]: "skipped" } }), "hold");
  }
  for (const field of ["head", "base", "accepted", "pushSha", "currentMain"]) {
    assert.equal(next({ ...round, [field]: "0".repeat(40) }), "hold");
  }
  assert.equal(next({ ...round, approval: undefined }), "hold");
  assert.equal(next({ ...round, prepared: false }), "hold");
  const beforeMerge = { ...round, accepted: undefined, merge: undefined };
  assert.equal(next(beforeMerge), "review merge");
  assert.equal(next({ ...beforeMerge, head: "1".repeat(40) }), "hold");
});

test("independent contenders compete for one create-only Git ref", async t => {
  const cwd = temporary(t);
  execFileSync("git", ["init", "-q", "--bare", cwd]);
  const git = (args, input = "") => execFileSync("git", args, { cwd, encoding: "utf8", input }).trim();
  const tree = git(["mktree"]);
  const sha = git(["-c", "user.name=Fixture", "-c", "user.email=test@example.invalid",
    "commit-tree", tree, "-m", "synthetic base"]);
  const contender = () => claim({
    kind: "release", target: "main", authorized: true, base: sha, frozenDevelop: sha, prepared: false,
  }, async ({ ref, sha }) => {
    await promisify(execFile)("git", ["update-ref", ref, sha, "0".repeat(40)], { cwd });
  });
  const results = await Promise.all([contender(), contender()]);
  assert.deepEqual(results.sort(), ["claimed", "hold"]);
  assert.equal(await contender(), "hold");
  assert.equal(execFileSync("git", ["rev-parse", "refs/heads/release/editor"], { cwd, encoding: "utf8" }).trim(), sha);
});

test("frozen work and interrupted delivery use independent snapshots", () => {
  const round = release();
  assert.deepEqual(next({ ...round, prepared: false, accepted: undefined }), { mergeInto: round.base, include: round.frozenDevelop });
  const writes = [];
  function fakeWriter(snapshot) {
    const result = next(structuredClone(snapshot));
    if (result.destination) writes.push(result.destination);
    return result;
  }
  for (const kind of ["sync", "feature"]) fakeWriter({ ...round, target: "develop", kind });
  fakeWriter({ ...round, head: "0".repeat(40) });
  fakeWriter(round);
  const resumed = release();
  resumed.deliveries[0].state = "verified";
  fakeWriter(resumed);
  assert.deepEqual(writes, ["first", "second"]);
  resumed.deliveries[1].state = "verified";
  assert.equal(next(resumed), "sync only");
});
