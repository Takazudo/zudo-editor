import assert from "node:assert/strict";
import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

export const skills = ["l-release", "l-release-audit", "l-release-recover", "l-zudo-bump", "l-deps-bump"];
const legacy = "l-make-release";

export function check(root, write = false) {
  const stat = file => lstatSync(join(root, file), { throwIfNoEntry: false });
  function read(file) {
    assert(stat(file)?.isFile(), file);
    return readFileSync(join(root, file), "utf8");
  }
  for (const scope of ["", "doc/"]) {
    const common = read(scope + "AGENTS.md");
    assert(common.trim() && !/@(?:AGENTS|CLAUDE)\.md/i.test(common));
    assert.equal(read(scope + "CLAUDE.md"), "@AGENTS.md\n");
  }
  const managed = [...skills, legacy];
  function discover(client, dir) {
    if (!stat(dir)?.isDirectory()) return;
    for (const item of readdirSync(join(root, dir), { withFileTypes: true })) {
      const file = join(dir, item.name);
      if (item.isDirectory()) discover(client, file);
      if (item.name !== "SKILL.md" || !item.isFile()) continue;
      const header = read(file).match(/^\uFEFF?---\s*\r?\n([\s\S]*?)^---\s*$/m)?.[1] ?? "";
      const names = header.matchAll(/^[ \t]*["']?name["']?\s*:\s*["']?([^"'\s#]+)["']?\s*(?:#.*)?$/gm);
      for (const [, name] of names) {
        if (!managed.includes(name)) continue;
        assert(client !== ".codex" && file === join(client, "skills", name, "SKILL.md"),
          "duplicate skill " + name + " in " + file);
      }
    }
  }
  for (const client of [".agents", ".claude", ".codex", ".grok"]) {
    if (stat(client)?.isDirectory()) discover(client, join(client, "skills"));
  }
  for (const name of managed) {
    const target = name === legacy ? "l-release" : name;
    const src = ".agents/skills/" + target + "/SKILL.md";
    for (const part of [".agents", ".agents/skills", dirname(src)]) assert(stat(part)?.isDirectory(), part);
    const body = read(src);
    assert(body.startsWith("---\nname: " + target + "\ndescription: "));
    assert(!body.includes("/SKILL.md") && body.split("---\n\n")[1]?.trim());
    assert(!stat(".codex/skills/" + name), name);
    for (const client of name === legacy ? [".agents", ".claude", ".grok"] : [".claude", ".grok"]) {
      const dir = client + "/skills/" + name;
      const file = dir + "/SKILL.md";
      const entry = [
        "---", "name: " + name, body.split("\n")[2], "disable-model-invocation: true", "---", "",
        "Read " + relative(dir, src).replaceAll("\\", "/") + " relative to this file",
        "(repository root: " + src + "). Stop if missing.",
        "Follow it with all arguments unchanged, including order, quoting and flags: $ARGUMENTS", "",
      ].join("\n");
      for (const part of [client, client + "/skills", dir, file]) assert(!stat(part)?.isSymbolicLink(), part);
      if (write) {
        mkdirSync(join(root, dir), { recursive: true });
        writeFileSync(join(root, file), entry);
      }
      assert.equal(read(file), entry, file);
    }
  }
}

if (import.meta.main) check(process.cwd(), process.argv.includes("--write"));
