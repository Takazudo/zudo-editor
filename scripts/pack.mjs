#!/usr/bin/env node
// Usage: node scripts/pack.mjs [--private] [--out <directory>]
// Builds the candidate in a fresh directory, packs it with npm and inspects the archive.
import { createCandidate } from "./pack-lib.mjs";

const outIndex = process.argv.indexOf("--out");
const out = outIndex === -1 ? undefined : process.argv[outIndex + 1];
const summary = await createCandidate(out, process.argv.includes("--private"));
for (const entry of summary.entries) console.log(`${String(entry.size).padStart(7)}  ${entry.path}`);
console.log(`tarball   ${summary.tarball}`);
console.log(`size      ${summary.sizeBytes} bytes (unpacked ${summary.unpackedBytes})`);
console.log(`sha256    ${summary.sha256}`);
console.log(`report    ${summary.work}/pack-report.json`);
if (summary.inspection.errors.length) {
  console.error(`pack: inspection failed:\n- ${summary.inspection.errors.join("\n- ")}`);
  process.exit(1);
}
console.log("pack: inspection passed");
