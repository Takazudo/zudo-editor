import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { parse } from "parse5";

const origin = "https://zudo-editor.zudolab.dev";
const read = path => readFileSync(path, "utf8");
const files = dir => readdirSync(dir, { recursive: true }).sort();
const docs = files("src/content/docs").filter(f => f.endsWith(".mdx"));
assert.deepEqual(files("src/content/docs-ja").filter(f => f.endsWith(".mdx")), docs);
const search = JSON.parse(read("dist/search-index.json"));
for (const file of docs) {
  const examples = [];
  for (const locale of ["", "ja"]) {
    const source = read("src/content/docs" + (locale ? "-ja" : "") + "/" + file);
    examples.push(source.match(/```[^]*?```/g) ?? []);
    const route = (locale ? "/ja" : "") + "/docs/" + file.replace(/(\/index)?\.mdx$/, "");
    assert(search.some(entry => entry.url === route && entry.body.trim()), route);
    assert(read("dist" + route + "/index.html").includes(origin + route), route);
  }
  assert.deepEqual(...examples, file);
}

const ids = new Map();
const links = [];
for (const file of files("dist").filter(f => f.endsWith(".html"))) {
  const path = "/" + file.replace(/index\.html$/, "");
  const html = read("dist/" + file);
  assert(!/Your Name|Ze Scaffold|zdtp\.zudolab|\/workspace\/|0\.0\.0-stage\.tgz/.test(html), file);
  const anchors = new Set();
  ids.set(path.replace(/\/$/, ""), anchors);
  function visit(node) {
    const attrs = Object.fromEntries((node.attrs ?? []).map(a => [a.name, a.value]));
    if (attrs.id) anchors.add(attrs.id);
    if (attrs.rel === "canonical") assert.equal(attrs.href, origin + (path.replace(/\/$/, "") || "/"), file);
    for (const value of [attrs.src, attrs.href, attrs.property === "og:image" && attrs.content]) {
      if (!value) continue;
      const target = new URL(value, origin + path);
      if (target.origin === origin) links.push([file, target]);
    }
    node.childNodes?.forEach(visit);
  }
  visit(parse(html));
}
for (const [file, url] of links) {
  const path = decodeURIComponent(url.pathname).replace(/\/$/, "");
  const message = file + " → " + url.href;
  assert(ids.has(path) || statSync("dist" + path, { throwIfNoEntry: false })?.isFile(), message);
  if (url.hash) assert(ids.get(path)?.has(decodeURIComponent(url.hash.slice(1))), message);
}
for (const prefix of ["", "ja/"]) assert(read("dist/" + prefix + "llms.txt").includes("zudo-editor"));
console.log(ids.size, "HTML pages,", links.length, "internal references,", docs.length, "locale pairs");
