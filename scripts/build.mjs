import { rm } from "node:fs/promises";
import { packageDirectory, run } from "./pack-lib.mjs";

await rm(new URL("../dist/", import.meta.url), { recursive: true, force: true });
run(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.build.json"], {
  cwd: packageDirectory, capture: false,
});
