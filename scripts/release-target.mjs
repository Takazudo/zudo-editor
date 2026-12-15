import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { target } from "./release-gates.mjs";

const env = process.env;
assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
assert.equal(env.GITHUB_SHA, env.REVISION);
assert.equal(env.GITHUB_RUN_ATTEMPT, "1", "start a fresh dispatch");
assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), env.REVISION);
target({
  repository: env.GITHUB_REPOSITORY, ref: env.GITHUB_REF, head: env.MAIN_SHA, sha: env.REVISION,
  version: env.VERSION, mode: env.MODE, protectedRef: env.GITHUB_REF_PROTECTED, approved: env.APPROVED,
}, JSON.parse(readFileSync("package.json")));
assert.equal(env.GITHUB_REF_PROTECTED, "true");
