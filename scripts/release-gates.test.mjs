// @vitest-environment node
import { waitForPublication } from "./registry-check.mjs";
import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { published, provenance, available, hash, name, releasable, repo, target, verifyEvidence } from "./release-gates.mjs";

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
  expect(() => target({ ...dry, mode: "publish", protectedRef: "true", approved: record.digest }, legacy)).toThrow();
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
  { sha: "short" }, { version: version === "1.0.0" ? "1.0.1" : "1.0.0" }, { mode: "stage" },
])("rejects a mismatched target %j", patch => {
  expect(() => target({ ...dispatch, ...patch }, source)).toThrow();
});

it("requires protected main and exact public metadata", () => {
  const publish = { ...dispatch, version: release.version, mode: "publish", approved: record.digest };
  expect(() => target(publish, release)).toThrow();
  target({ ...publish, protectedRef: "true" }, release);
  for (const patch of [{ name: "other" }, { repository: {} }, { publishConfig: {} }]) {
    expect(() => target(dispatch, { ...source, ...patch })).toThrow();
  }
});

it("rejects an existing version or a missing registry history", () => {
  available({ name, "dist-tags": { latest: "0.9.0" }, versions: { "0.9.0": {} } }, release.version);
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

it("permits bootstrap and numeric increases, blocks prereleases, reuse and rollback", () => {
  const registry = latest => ({ name, "dist-tags": { latest }, versions: { [latest]: {} } });
  const bootstrap = registry("0.0.0-stage");
  available(bootstrap, "0.1.2");
  available(registry("0.1.9"), "0.1.10");
  for (const bad of ["0.1.2-alpha", "0.1.2+build", "0.01.2", "0.0.0", "1.0.99999999999999999"]) {
    expect(() => available(bootstrap, bad)).toThrow();
  }
  for (const prior of ["0.1.2", "0.2.0", "1.0.0", "0.2.0-beta"]) {
    expect(() => available(registry(prior), "0.1.2")).toThrow();
  }
  const drift = registry("0.1.1");
  drift.versions["0.1.3"] = {};
  expect(() => available(drift, "0.1.2")).toThrow();
  expect(() => available({ ...bootstrap, "dist-tags": {} }, "0.1.2")).toThrow();
});

it("requires matching latest, package integrity and workflow provenance", async () => {
  const { createHash } = await import("node:crypto");
  const digest = createHash("sha512").update(archive).digest();
  const predicateType = "https://slsa.dev/provenance/v1";
  const url = "https://registry.npmjs.org/-/npm/v1/attestations/test";
  const dist = { integrity: "sha512-" + digest.toString("base64"), attestations: { url, provenance: { predicateType } } };
  const data = { name, "dist-tags": { latest: version }, versions: { [version]: { name, version, dist } } };
  expect(published(data, version, archive)).toBe(url);
  expect(() => published(data, version, Buffer.from("wrong"))).toThrow();
  expect(() => published({ ...data, "dist-tags": { latest: "other" } }, version, archive)).toThrow();
  const workflow = { repository: "https://github.com/" + repo, ref: "refs/heads/main", path: ".github/workflows/publish-zudo-editor.yml" };
  const statement = {
    predicateType, subject: [{ digest: { sha512: digest.toString("hex") } }],
    predicate: { buildDefinition: { externalParameters: { workflow }, resolvedDependencies: [{ digest: { gitCommit: sha } }] } },
  };
  const proof = () => ({ attestations: [{ predicateType, bundle: { dsseEnvelope: {
    payload: Buffer.from(JSON.stringify(statement)).toString("base64"),
  } } }] });
  provenance(proof(), archive, sha);
  expect(() => provenance(proof(), archive, "other")).toThrow();
  expect(() => provenance({ attestations: [] }, archive, sha)).toThrow();
  const pause = vi.fn();
  const pending = { name, "dist-tags": { latest: "0.0.0-stage" }, versions: { "0.0.0-stage": {} } };
  const read = vi.fn()
    .mockRejectedValueOnce(Object.assign(new Error("not found"), { status: 404 }))
    .mockResolvedValueOnce(pending)
    .mockResolvedValueOnce(data)
    .mockResolvedValueOnce({ attestations: [] })
    .mockResolvedValueOnce(data)
    .mockResolvedValueOnce(proof());
  await expect(waitForPublication(version, archive, sha, read, pause)).resolves.toBe(url);
  expect(pause).toHaveBeenCalledTimes(3);
  expect(read).toHaveBeenLastCalledWith(url);
  pause.mockClear();
  await expect(waitForPublication(version, Buffer.from("bad"), sha, () => data, pause)).rejects.toThrow();
  workflow.ref = "refs/heads/other";
  await expect(waitForPublication(version, archive, sha, link => link ? proof() : data, pause)).rejects.toThrow();
  expect(pause).not.toHaveBeenCalled();
  expect(() => provenance(proof(), archive, sha)).toThrow();
});

it("bounds stale readback and never accepts an unexpected latest", async () => {
  const stale = { name, "dist-tags": { latest: "0.0.0-stage" }, versions: { "0.0.0-stage": {} } };
  const read = vi.fn(() => stale);
  const pause = vi.fn();
  await expect(waitForPublication(version, archive, sha, read, pause)).rejects.toThrow("without republishing");
  expect(read).toHaveBeenCalledTimes(21);
  expect(pause).toHaveBeenCalledTimes(20);
  expect(pause).toHaveBeenCalledWith(15000);
  pause.mockClear();
  const newer = { name, "dist-tags": { latest: "9.0.0" }, versions: { "9.0.0": {} } };
  await expect(waitForPublication("1.0.0", archive, sha, () => newer, pause)).rejects.toThrow("must exceed");
  expect(pause).not.toHaveBeenCalled();
});
