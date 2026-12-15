import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = ".cloudflare/output/v1/";
const config = path => JSON.parse(readFileSync(root + path, "utf8"));
assert.equal(config("config.json").buildContext.mode, "production");
const worker = config("workers/default/worker.config.json");
assert.equal(worker.name, "zudo-editor-docs");
for (const key of ["domains", "routes", "route", "triggers"]) {
  assert(!Object.hasOwn(worker, key), `Unexpected Worker routing field: ${key}`);
}
assert.equal(worker.workersDev, false);
assert.equal(worker.previewUrls, false);
assert(readFileSync("dist/index.html", "utf8").includes("https://zudo-editor.zudolab.dev/"));
assert.equal(worker.env.ASSETS.type, "assets");
assert.equal(worker.manifest.mainModule, "_worker.js");
for (const path of ["index.html", "ja/index.html", "search-index.json", "img/logo.svg"]) {
  assert.deepEqual(readFileSync(root + "workers/default/assets/" + path), readFileSync("dist/" + path));
}
