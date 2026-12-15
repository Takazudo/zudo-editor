import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const repo = "Takazudo/zudo-editor";
export const name = "@takazudo/zudo-editor";
export const registry = "https://registry.npmjs.org";
const url = "git+https://github.com/Takazudo/zudo-editor.git";
export const hash = bytes => createHash("sha256").update(bytes).digest("hex");

export function target({ repository, ref, head, sha, version, mode, protectedRef, approved }, source) {
  assert.equal(repository, repo);
  assert.equal(ref, "refs/heads/main");
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.equal(head, sha, "stale main");
  assert.ok(["dry-run", "publish"].includes(mode));
  assert.equal(source.name, name);
  assert.equal(source.repository?.url, url);
  assert.deepEqual(source.publishConfig, { registry, access: "public" });
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.equal(source.version, version);
  if (mode === "publish") {
    assert.equal(protectedRef, "true", "protected main required");
    assert.match(approved, /^[a-f0-9]{64}$/);
    releasable(source, version);
  }
}

export function releasable(pkg, version) {
  assert.equal(pkg.name, name);
  assert.equal(pkg.version, version);
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.notEqual(version, "0.0.0", "unversioned");
  assert.equal(pkg.private, false, "explicit public decision required");
  assert.equal(pkg.repository?.url, url);
  assert.deepEqual(pkg.publishConfig, { registry, access: "public" });
  assert.equal(pkg.license, "MIT", "expected MIT license");
  assert.equal(pkg.author, "Takeshi Takatsudo");
}

export function verifyEvidence(record, expected, bytes, inventory) {
  assert.equal(record.name, name);
  for (const key of ["sha", "version", "run", "attempt", "ci"]) {
    assert.ok(expected[key] && record[key] === expected[key], "missing or stale " + key);
  }
  assert.match(expected.digest, /^[0-9a-f]{64}$/);
  assert.equal(record.digest, expected.digest);
  assert.equal(hash(bytes), expected.digest);
  assert.equal(bytes.length, record.size);
  assert.ok(inventory.length && new Set(inventory).size === inventory.length, "duplicate or empty inventory");
  assert.deepEqual(record.files, inventory);
  assert.deepEqual(record.consumers, ["composer", "doc-cloud"]);
  assert.deepEqual(record.checks.map(check => check.consumer), record.consumers);
  for (const check of record.checks) {
    assert.equal(check.browser, "chromium");
    assert.equal(check.status, "passed");
    assert.ok(Number.isSafeInteger(check.total) && check.total > 0 && check.passed === check.total);
  }
}

function stable(version) {
  assert.equal(typeof version, "string");
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  const parts = version.split(".").map(Number);
  assert.ok(parts.every(Number.isSafeInteger));
  return parts;
}

export function available(packument, version) {
  assert.equal(packument.name, name);
  const next = stable(version);
  assert.notEqual(version, "0.0.0");
  assert.ok(!Object.hasOwn(packument.versions, version), "existing version");
  const latest = packument["dist-tags"]?.latest;
  assert.ok(latest && Object.hasOwn(packument.versions, latest), "missing latest");
  for (const key of Object.keys(packument.versions)) {
    if (key === "0.0.0-stage") continue;
    const prior = stable(key);
    const index = next.findIndex((part, i) => part !== prior[i]);
    assert.ok(index >= 0 && next[index] > prior[index], "must exceed every public version");
  }
}

export async function registryJSON(url = registry + "/@takazudo%2fzudo-editor") {
  assert.equal(new URL(url).origin, registry);
  const response = await fetch(url, {
    redirect: "error", signal: AbortSignal.timeout(15000), headers: { "cache-control": "no-cache" },
  });
  if (response.status !== 200) {
    throw Object.assign(new Error("registry HTTP " + response.status), { status: response.status });
  }
  return response.json();
}

export function published(packument, version, bytes) {
  assert.equal(packument.name, name);
  assert.equal(packument["dist-tags"].latest, version, "unexpected latest");
  const pkg = packument.versions[version];
  verifyPackage(pkg, version, bytes);
  const attestations = pkg.dist.attestations;
  assert.equal(attestations.provenance.predicateType, "https://slsa.dev/provenance/v1");
  assert.ok(attestations.url.startsWith(registry + "/-/npm/v1/attestations/"));
  return attestations.url;
}

export function verifyPackage(pkg, version, bytes) {
  assert.equal(pkg.name, name);
  assert.equal(pkg.version, version);
  const integrity = "sha512-" + createHash("sha512").update(bytes).digest("base64");
  assert.equal(pkg.dist.integrity, integrity);
}

export function provenance(data, bytes, revision) {
  const [entry, ...extra] = data.attestations.filter(item => item.predicateType === "https://slsa.dev/provenance/v1");
  assert.ok(entry && !extra.length);
  const statement = JSON.parse(Buffer.from(entry.bundle.dsseEnvelope.payload, "base64"));
  assert.equal(statement.predicateType, entry.predicateType);
  assert.equal(statement.subject.length, 1);
  assert.equal(statement.subject[0].digest.sha512, createHash("sha512").update(bytes).digest("hex"));
  const build = statement.predicate.buildDefinition;
  assert.deepEqual(build.externalParameters.workflow, {
    repository: "https://github.com/" + repo, ref: "refs/heads/main",
    path: ".github/workflows/publish-zudo-editor.yml",
  });
  assert.equal(build.resolvedDependencies[0].digest.gitCommit, revision);
}
