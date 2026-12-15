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
  assert.ok(["dry-run", "stage"].includes(mode));
  assert.equal(source.name, name);
  assert.equal(source.repository?.url, url);
  assert.deepEqual(source.publishConfig, { registry, access: "public" });
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.equal(source.version, version);
  if (mode === "stage") {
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

export function available(packument, version) {
  assert.equal(packument.name, name);
  assert.ok(packument.versions && Object.keys(packument.versions).length, "bootstrap requires an owner");
  assert.ok(!Object.hasOwn(packument.versions, version), "existing version");
}
