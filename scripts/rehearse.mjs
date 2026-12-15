import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createCandidate, makeWorkDirectory } from "./pack-lib.mjs";
import { name, hash, verifyEvidence } from "./release-gates.mjs";

const env = process.env;
for (const key of ["ACTIONS_ID_TOKEN_REQUEST_URL", "ACTIONS_ID_TOKEN_REQUEST_TOKEN", "NPM_TOKEN", "NODE_AUTH_TOKEN", "NPM_ID_TOKEN"]) {
  assert.ok(!env[key], "credential present in rehearsal");
}
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const sha = git("rev-parse", "HEAD");
if (env.GITHUB_ACTIONS) assert.equal(sha, env.GITHUB_SHA);
const clean = () => assert.equal(git("status", "--porcelain=v1", "--untracked-files=all"), "", "dirty checkout");
clean();
const parent = await makeWorkDirectory("editor-evidence");
const candidate = await createCandidate(parent);
assert.deepEqual(candidate.inspection.errors, []);
const verification = join(parent, "checks");
execFileSync(process.execPath, ["scripts/verify-pack.mjs", "--tarball", candidate.tarball, "--out", verification], { stdio: "inherit" });
const runs = readdirSync(verification);
assert.equal(runs.length, 1);
const report = JSON.parse(readFileSync(join(verification, runs[0], "verify-report.json")));
assert.ok(report.ok && report.matrix.ok);
assert.equal(report.archive.sha256, candidate.sha256);
const consumers = report.matrix.entries.map(entry => {
  assert.ok(entry.browser === "chromium" && entry.status === "passed" && entry.total > 0 && entry.total === entry.passed);
  return entry.consumer;
});
const out = env.EVIDENCE_DIR || join(parent, "evidence");
mkdirSync(out);
const archive = join(out, "editor.tgz");
copyFileSync(candidate.tarball, archive);
const files = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" }).trim().split("\n").sort();
assert.deepEqual(files, candidate.entries.map(entry => entry.path).sort());
const record = {
  mode: env.MODE || "dry-run", name, sha, version: candidate.stagedManifest.version, digest: candidate.sha256, size: candidate.sizeBytes,
  files, consumers, run: env.GITHUB_RUN_ID || "local", attempt: env.GITHUB_RUN_ATTEMPT || "1",
  ci: env.CI_RUN || "local", checks: report.matrix.entries, node: process.version,
  npm: execFileSync("npm", ["--version"], { encoding: "utf8" }).trim(),
};
verifyEvidence(record, record, readFileSync(archive), files);
clean();
const evidence = JSON.stringify(record, null, 2) + "\n";
writeFileSync(join(out, "evidence.json"), evidence);
console.log(out, evidence);
if (env.GITHUB_OUTPUT) writeFileSync(env.GITHUB_OUTPUT, `digest=${record.digest}\nevidence=${hash(evidence)}\n`, { flag: "a" });
