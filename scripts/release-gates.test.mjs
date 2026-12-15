// @vitest-environment node
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { available, hash, name, releasable, repo, target, verifyEvidence } from "./release-gates.mjs";

const source = JSON.parse(readFileSync("package.json"));
const sha = "1".repeat(40);
const version = source.version;
const dispatch = { repository: repo, head: sha, sha, version, ref: "refs/heads/main", mode: "dry-run" };
const archive = Buffer.from("fixture");
const files = ["package/package.json"];
const checks = ["composer", "doc-cloud"].map(consumer => ({
  consumer, browser: "chromium", status: "passed", passed: 42, total: 42,
}));
const record = {
  checks,
  name, sha, version, digest: hash(archive), size: archive.length, files,
  run: "123", attempt: "1", ci: "456", consumers: ["composer", "doc-cloud"],
};
const release = { ...source, private: false, version: "1.0.0", license: "MIT" };

it("allows rehearsal but blocks submission even with a digest on protected main", () => {
  const legacy = { ...source, private: true, version: "0.0.0" };
  const dry = { ...dispatch, version: legacy.version };
  target(dry, legacy);
  expect(() => target({ ...dry, mode: "stage", protectedRef: "true", approved: record.digest }, legacy)).toThrow();
  expect(() => releasable({ ...legacy, private: false }, legacy.version)).toThrow();
  expect(() => releasable({ ...source, private: true }, version)).toThrow();
  expect(() => releasable({ ...source, license: "other" }, version)).toThrow();
  target(dispatch, source);
  releasable(source, version);
  expect(() => releasable({ ...release, private: true }, release.version)).toThrow();
  expect(() => releasable({ ...release, license: undefined }, release.version)).toThrow();
});

it.each([
  { repository: "someone/fork" }, { ref: "refs/tags/test" }, { head: "2".repeat(40) },
  { sha: "short" }, { version: version === "1.0.0" ? "1.0.1" : "1.0.0" }, { mode: "publish" },
])("rejects a mismatched target %j", patch => {
  expect(() => target({ ...dispatch, ...patch }, source)).toThrow();
});

it("requires protected main and exact public metadata", () => {
  const stage = { ...dispatch, version: release.version, mode: "stage", approved: record.digest };
  expect(() => target(stage, release)).toThrow();
  target({ ...stage, protectedRef: "true" }, release);
  for (const patch of [{ name: "other" }, { repository: {} }, { publishConfig: {} }]) {
    expect(() => target(dispatch, { ...source, ...patch })).toThrow();
  }
});

it("rejects an existing version or a missing registry history", () => {
  available({ name, versions: { "0.9.0": {} } }, release.version);
  expect(() => available({ name, versions: { "1.0.0": {} } }, release.version)).toThrow();
  expect(() => available({ name, versions: {} }, release.version)).toThrow();
});

it("checks bytes, unique files and complete same-run evidence", () => {
  verifyEvidence(record, record, archive, files);
  for (const patch of [{ run: "" }, { attempt: "2" }, { ci: "" }, { digest: "bad" }, { sha: "" },
    { consumers: ["composer", "composer"] }, { consumers: [] }, { checks: [] }, { checks: [checks[0], checks[0]] },
    { checks: [checks[0], { ...checks[1], status: "failed" }] }, { files: [] }]) {
    expect(() => verifyEvidence({ ...record, ...patch }, record, archive, files)).toThrow();
  }
  expect(() => verifyEvidence(record, record, Buffer.from("changed"), files)).toThrow();
  expect(() => verifyEvidence(record, record, archive, [...files, ...files])).toThrow();
});
