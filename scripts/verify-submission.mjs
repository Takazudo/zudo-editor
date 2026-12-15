import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { available, hash, registry, releasable, verifyEvidence } from "./release-gates.mjs";
import "./release-target.mjs";

const env = process.env;
assert.equal(env.MODE, "stage");
assert.equal(env.APPROVED, env.DIGEST);
assert.match(env.CI_RUN, /^\d+$/);
assert.deepEqual(readdirSync(env.EVIDENCE_DIR).sort(), ["editor.tgz", "evidence.json"]);
const evidence = readFileSync(join(env.EVIDENCE_DIR, "evidence.json"));
assert.equal(hash(evidence), env.EVIDENCE_HASH);
const archive = join(env.EVIDENCE_DIR, "editor.tgz");
const bytes = readFileSync(archive);
assert.equal(hash(bytes), env.APPROVED);
const tar = (...args) => execFileSync("tar", args, { encoding: "utf8" });
verifyEvidence(JSON.parse(evidence), {
  sha: env.REVISION, version: env.VERSION, run: env.GITHUB_RUN_ID,
  attempt: env.GITHUB_RUN_ATTEMPT, ci: env.CI_RUN, digest: env.APPROVED,
}, bytes, tar("-tzf", archive).trim().split("\n").sort());
const manifest = JSON.parse(tar("-xOf", archive, "package/package.json"));
releasable(manifest, env.VERSION);
assert.equal(tar("-xOf", archive, "package/LICENSE"), readFileSync("LICENSE", "utf8"));
assert.equal(manifest.license, JSON.parse(readFileSync("package.json")).license);
const response = await fetch(registry + "/@takazudo%2fzudo-editor", { redirect: "error", signal: AbortSignal.timeout(15000) });
assert.equal(response.status, 200, "existing public package required");
available(await response.json(), env.VERSION);
