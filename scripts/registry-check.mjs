import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { available, hash, provenance, published, registryJSON } from "./release-gates.mjs";

const { VERSION, REVISION, EVIDENCE_DIR, DIGEST } = process.env;
const packument = await registryJSON();
if (process.argv[2] === "before") {
  available(packument, VERSION);
  console.log("Registry preflight passed", VERSION, "previous latest", packument["dist-tags"].latest);
} else {
  assert.equal(process.argv[2], "after");
  const bytes = readFileSync(join(EVIDENCE_DIR, "editor.tgz"));
  assert.equal(hash(bytes), DIGEST);
  const url = published(packument, VERSION, bytes);
  provenance(await registryJSON(url), bytes, REVISION);
  console.log("Registry latest, integrity and provenance matched", VERSION, REVISION, DIGEST, url);
}
