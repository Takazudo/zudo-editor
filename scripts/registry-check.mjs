import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { available, hash, name, provenance, published, registryJSON, verifyPackage } from "./release-gates.mjs";

async function readback(version, bytes, revision, read) {
  const data = await read();
  assert.equal(data.name, name);
  const latest = data["dist-tags"].latest;
  const pkg = data.versions[version];
  if (pkg) verifyPackage(pkg, version, bytes);
  if (latest !== version) {
    // Only an older public state is consistent with propagation.
    const prior = { ...data.versions };
    delete prior[version];
    available({ ...data, versions: prior }, version);
    return { pending: "latest is still " + latest };
  }
  if (!pkg?.dist.attestations?.provenance) return { pending: "version or provenance missing" };
  const url = published(data, version, bytes);
  const proof = await read(url);
  if (!proof.attestations.some(item => item.predicateType === "https://slsa.dev/provenance/v1")) {
    return { pending: "SLSA statement missing" };
  }
  provenance(proof, bytes, revision);
  return { url };
}

// Only GETs are repeated. Never retry bad bytes, unexpected provenance or a newer latest.
export async function waitForPublication(version, bytes, revision, read = registryJSON, pause = sleep) {
  for (let attempt = 1; ; attempt++) {
    let result;
    try {
      result = await readback(version, bytes, revision, read);
    } catch (error) {
      if (![404, 429, 500, 502, 503, 504].includes(error.status) && error.name !== "TimeoutError") throw error;
      result = { pending: error.message };
    }
    if (result.url) return result.url;
    if (attempt === 21) throw new Error("Registry verification incomplete: " + result.pending + ". Reconcile without republishing.");
    console.log("Registry read", attempt, result.pending, "retrying GET in 15s");
    await pause(15000);
  }
}

if (import.meta.main) {
  const { VERSION, REVISION, EVIDENCE_DIR, DIGEST } = process.env;
  if (process.argv[2] === "before") {
    const packument = await registryJSON();
    available(packument, VERSION);
    console.log("Registry preflight passed", VERSION, "previous latest", packument["dist-tags"].latest);
  } else {
    assert.equal(process.argv[2], "after");
    const bytes = readFileSync(join(EVIDENCE_DIR, "editor.tgz"));
    assert.equal(hash(bytes), DIGEST);
    const url = await waitForPublication(VERSION, bytes, REVISION);
    console.log("Registry latest, integrity and provenance matched", VERSION, REVISION, DIGEST, url);
  }
}
