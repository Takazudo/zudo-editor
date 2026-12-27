import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const skip = /^(?:node_modules|fixtures?|dist|build|coverage|vendor|out|cache|target|generated|screenshots|\.git)$/;
export function inventory(root) {
  const roots = [], manifests = [], review = [];
  function visit(dir) {
    const entries = readdirSync(join(root, dir), { withFileTypes: true });
    if (dir !== "." && entries.some(e => e.name === ".git")) return;
    for (const entry of entries) {
      const file = join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (/^(templates?|starters?|examples?|vendor|generated|fixtures?)$/.test(entry.name)) review.push(file);
        else if (!entry.name.startsWith(".") && !skip.test(entry.name)) visit(file);
      } else if (entry.isFile()) {
        if (entry.name === "package.json") manifests.push(file);
        if (entry.name === "pnpm-lock.yaml") roots.push(dir);
        if (/pins|fixture\.json/i.test(entry.name)) review.push(file);
        if (entry.name === "pnpm-workspace.yaml") {
          const settings = readFileSync(join(root, file), "utf8");
          for (const key of ["catalog", "catalogs", "overrides"]) {
            if (new RegExp("^" + key + ":", "m").test(settings)) review.push({ file, key });
          }
        }
      }
    }
  }
  visit(".");
  return { roots, manifests, review };
}

// Only concrete SemVer with an optional range prefix is eligible.
function parse(value) {
  assert.equal(typeof value, "string", "invalid dependency spec");
  const match = /^([~^]?)(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\w.-]+))?(?:\+([0-9A-Za-z.-]+))?$/.exec(value);
  if (!match) return;
  const [, prefix, major, minor, patch, suffix, build] = match;
  const pre = suffix?.split(".") ?? [];
  if (pre.some(x => !x || /_|^0\d+$/.test(x)) || build?.split(".").includes("")) return;
  return { value, prefix, core: [major, minor, patch], pre };
}

function compare(a, b) {
  const identifiers = (left, right) => {
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      const x = left[i], y = right[i];
      if (x === y) continue;
      const numeric = s => /^\d+$/.test(s);
      if (numeric(x) !== numeric(y)) return numeric(x) ? -1 : 1;
      return (numeric(x) ? BigInt(x) < BigInt(y) : x < y) ? -1 : 1;
    }
    return left.length - right.length;
  };
  return identifiers(a.core, b.core) ||
    (a.pre.length && b.pre.length ? identifiers(a.pre, b.pre) : b.pre.length - a.pre.length);
}

export function choose(spec, data, thirdParty = false) {
  const from = parse(spec);
  const tags = data["dist-tags"];
  const versions = Object.keys(data.versions).map(parse).filter(v => v && !v.prefix).sort(compare);
  const latest = versions.find(v => v.value === tags.latest && !v.pre.length);
  const [line] = from.pre;
  let candidate = latest, reason = "stable latest";
  if (line) {
    if (versions.some(v => !v.pre.length && compare(v, from) > 0)) return { hold: "review graduation" };
    candidate = versions.filter(v => v.pre[0] === line && v.core.join(".") === from.core.join(".")).at(-1);
    reason = tags[line] === candidate?.value ? "same prerelease line" : "stale or missing tag, highest same line";
  } else if (thirdParty) {
    candidate = versions.filter(v => !v.pre.length && v.core[0] === from.core[0]).at(-1);
    reason = "same major, review published fixes";
  }
  if (!candidate) return { hold: "missing eligible published version" };
  if (compare(candidate, from) < 0) return { hold: "older candidate" };
  return { next: from.prefix + candidate.value, reason };
}

function lookup(name) {
  return fetch("https://registry.npmjs.org/" + encodeURIComponent(name), {
    signal: AbortSignal.timeout(30000), headers: { accept: "application/vnd.npm.install-v1+json" },
  }).then(response => {
    assert(response.ok, name + " registry HTTP " + response.status);
    return response.json();
  });
}

export function nativeAudit(cwd, execute = spawnSync) {
  const result = execute("pnpm", ["audit", "--json"], { cwd, encoding: "utf8", maxBuffer: 16 << 20 });
  try {
    const report = JSON.parse(result.stdout);
    const counts = report.metadata?.vulnerabilities;
    const valid = counts && typeof counts === "object" && !Array.isArray(counts) &&
      Object.keys(counts).length > 0 && Object.entries(counts).every(([key, n]) =>
        ["info", "low", "moderate", "high", "critical", "total"].includes(key) &&
        Number.isSafeInteger(n) && n >= 0);
    if (valid && !result.error && !report.error && !report.code && [0, 1].includes(result.status)) {
      const found = Object.values(counts).some(n => n > 0);
      if (found || result.status === 0) return { state: found ? "advisories" : "clean", report };
    }
  } catch { /* Non-JSON failures cannot establish advisory status. */ }
  return { state: "error", status: result.status };
}

export async function run(root, args, { resolve = lookup, audit = nativeAudit, scan = inventory } = {}) {
  const apply = args.includes("--apply") && !args.includes("--dry-run");
  const composite = args.includes("--composite");
  assert(!composite || !apply, "apply composite changes together by hand after review");
  const names = args.filter(arg => !arg.startsWith("--"));
  for (const flag of args.filter(arg => arg.startsWith("--"))) {
    assert(["--apply", "--dry-run", "--json", "--composite"].includes(flag) || /^--review=[a-f0-9]{64}$/.test(flag), flag);
  }
  const plan = scan(root);
  plan.sources = {};
  plan.changes = [];
  plan.reports = {};
  const cache = new Map(), writes = new Map();
  const sections = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
  const manifests = plan.manifests.map(file => {
    const path = join(root, file);
    const raw = readFileSync(path, "utf8");
    const pkg = JSON.parse(raw);
    const record = obj => obj && typeof obj === "object" && !Array.isArray(obj);
    assert(record(pkg), "invalid dependency manifest " + file);
    for (const key of sections) {
      if (!Object.hasOwn(pkg, key)) continue;
      assert(record(pkg[key]) && Object.entries(pkg[key]).every(([name, value]) =>
        name.trim() && typeof value === "string"), "invalid dependency section " + file + " " + key);
    }
    return { file, path, raw, pkg };
  });
  if (composite) for (const dir of plan.roots) plan.reports[dir] = await audit(join(root, dir));
  for (const { file, path, raw, pkg } of manifests) {
    plan.sources[file] = createHash("sha256").update(raw).digest("hex");
    if (pkg.overrides || pkg.pnpm?.overrides) plan.review.push({ file, kind: "overrides" });
    for (const section of sections) {
      for (const [name, spec] of Object.entries(pkg[section] ?? {})) {
        const first = name.startsWith("@takazudo/");
        const item = { file, section, name, spec };
        if (section === "peerDependencies" || !parse(spec)) {
          plan.review.push(item);
          continue;
        }
        if ((!first && !composite) || (names.length && !names.includes("all") && !names.includes(name))) continue;
        if (!cache.has(name)) cache.set(name, await resolve(name));
        const decision = choose(spec, cache.get(name), !first);
        plan.changes.push({ ...item, ...decision });
        if (decision.next && decision.next !== spec) {
          pkg[section][name] = decision.next;
          writes.set(path, { raw, pkg });
        }
      }
    }
  }
  plan.digest = createHash("sha256").update(JSON.stringify(plan)).digest("hex");
  if (apply) {
    assert(args.includes("--review=" + plan.digest), "review the current digest");
    assert(!plan.changes.some(c => c.hold), "resolve holds first");
    for (const [path, { raw }] of writes) assert.equal(readFileSync(path, "utf8"), raw);
    for (const [path, { pkg }] of writes) writeFileSync(path, JSON.stringify(pkg, null, 2) + "\n");
  }
  return plan;
}

if (import.meta.main) {
  const plan = await run(process.cwd(), process.argv.slice(2));
  if (process.argv.includes("--json")) console.log(JSON.stringify(plan));
  else console.dir(plan, { depth: null });
  if (Object.values(plan.reports).some(r => r.state === "error")) process.exitCode = 1;
}
