#!/usr/bin/env node
/**
 * Builds apps/api/assets/taxonomy/taxonomy.en.json.gz from Shopify's Standard Product Taxonomy
 * (MIT licence, github.com/Shopify/product-taxonomy). Run it when updating to a new release:
 *
 *   node apps/api/scripts/build-taxonomy.mjs <folder with categories.json and attributes.json>
 *
 * Those two files are the release's `dist/en/categories.json` and `dist/en/attributes.json`.
 * The output keeps only what ShopsYard uses: each category's id, full name and attributes, and
 * each attribute's name and values.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const src = process.argv[2];
if (!src) {
  console.error("usage: build-taxonomy.mjs <folder>");
  process.exit(1);
}
const short = (gid) => gid.slice(gid.lastIndexOf("/") + 1);
const cats = JSON.parse(readFileSync(join(src, "categories.json"), "utf8"));
const attrs = JSON.parse(readFileSync(join(src, "attributes.json"), "utf8"));

// Attributes some category uses, by handle; their values in taxonomy order.
const used = new Map();
for (const v of cats.verticals)
  for (const c of v.categories) for (const a of c.attributes) used.set(a.handle, null);
const attrList = [];
const index = new Map();
for (const a of attrs.attributes) {
  if (!used.has(a.handle) || index.has(a.handle)) continue;
  index.set(a.handle, attrList.length);
  attrList.push([a.handle, a.name, (a.values ?? []).map((x) => x.name)]);
}
const catList = [];
for (const v of cats.verticals)
  for (const c of v.categories)
    catList.push([
      short(c.id),
      c.full_name,
      c.attributes.map((a) => index.get(a.handle)).filter((i) => i !== undefined),
    ]);

const out = {
  version: cats.version,
  source: "Shopify Standard Product Taxonomy (MIT)",
  attrs: attrList,
  cats: catList,
};
const file = new URL("../assets/taxonomy/taxonomy.en.json.gz", import.meta.url);
writeFileSync(file, gzipSync(JSON.stringify(out), { level: 9 }));
console.log(`${catList.length} categories, ${attrList.length} attributes → ${file.pathname}`);
