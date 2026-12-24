import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

/**
 * Shopify's Standard Product Taxonomy (MIT licence, github.com/Shopify/product-taxonomy):
 * categories, the attributes that fit each (Size, Fabric, Neckline…) and their usual values.
 * Built into assets/taxonomy by scripts/build-taxonomy.mjs; read once, on first use.
 */
const FILE = join(__dirname, "..", "..", "assets", "taxonomy", "taxonomy.en.json.gz");

export interface TaxonomyAttribute {
  handle: string;
  name: string;
  values: string[];
}
export interface TaxonomyCategory {
  id: string;
  /** Last part of the path, e.g. "Abayas & Jilbabs". */
  name: string;
  /** "Apparel & Accessories > Clothing > … > Abayas & Jilbabs". */
  full_name: string;
}

interface Loaded {
  version: string;
  attrs: TaxonomyAttribute[];
  cats: (TaxonomyCategory & { attrs: number[]; words: Set<string>; path: Set<string> })[];
  byId: Map<string, number>;
  attrByHandle?: Map<string, TaxonomyAttribute>;
}

let data: Loaded | null = null;

/** Lower-case words, plurals folded ("Abayas" → "abaya"), codes and numbers dropped. */
export function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z\u00c0-\u024f]+/g) ?? [])
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map(singular);
}
function singular(w: string): string {
  if (w.endsWith("ies") && w.length > 4) return `${w.slice(0, -3)}y`;
  if (/[^aeiou]ves$/.test(w)) return `${w.slice(0, -3)}f`; // scarves → scarf
  if (/(ses|xes|ches|shes)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) return w.slice(0, -1);
  return w;
}
/** Words that say nothing about what the product is. */
const STOP = new Set(
  "and the for with new standard regular original premium luxury classic style edition set pack piece pcs size color colour black white red blue green pink grey gray beige brown navy gold silver small medium large".split(
    " ",
  ),
);

const PET = new Set(
  "pet dog puppy cat kitten bird fish aquarium horse animal hamster rabbit".split(" "),
);

function load(): Loaded {
  if (data) return data;
  const raw = JSON.parse(gunzipSync(readFileSync(FILE)).toString("utf8")) as {
    version: string;
    attrs: [string, string, string[]][];
    cats: [string, string, number[]][];
  };
  const cats = raw.cats.map(([id, full_name, attrs]) => {
    const parts = full_name.split(" > ");
    const name = parts[parts.length - 1]!;
    return {
      id,
      name,
      full_name,
      attrs,
      words: new Set(words(name)),
      path: new Set(words(parts.slice(0, -1).join(" "))),
    };
  });
  data = {
    version: raw.version,
    attrs: raw.attrs.map(([handle, name, values]) => ({ handle, name, values })),
    cats,
    byId: new Map(cats.map((c, i) => [c.id, i])),
  };
  return data;
}

const view = (c: TaxonomyCategory): TaxonomyCategory => ({
  id: c.id,
  name: c.name,
  full_name: c.full_name,
});

export function taxonomyVersion(): string {
  return load().version;
}

/** A category attribute by its handle ("color"), with its standard values. */
export function attribute(handle: string): TaxonomyAttribute | null {
  const d = load();
  if (!d.attrByHandle) d.attrByHandle = new Map(d.attrs.map((a) => [a.handle, a]));
  return d.attrByHandle.get(handle) ?? null;
}

export function categoryExists(id: string): boolean {
  return load().byId.has(id);
}

export function category(
  id: string,
): (TaxonomyCategory & { attributes: TaxonomyAttribute[] }) | null {
  const d = load();
  const i = d.byId.get(id);
  if (i === undefined) return null;
  const c = d.cats[i]!;
  return { ...view(c), attributes: c.attrs.map((a) => d.attrs[a]!) };
}

/** Categories whose name or path has every typed word (best matches first). */
export function searchCategories(q: string, limit = 20): TaxonomyCategory[] {
  const d = load();
  const terms = (q.toLowerCase().match(/[a-z\u00c0-\u024f]+/g) ?? []).map(singular);
  if (!terms.length) return [];
  const scored: [number, number][] = [];
  d.cats.forEach((c, i) => {
    const hay = c.full_name.toLowerCase();
    if (!terms.every((t) => hay.includes(t))) return;
    const inName = terms.filter((t) => c.name.toLowerCase().includes(t)).length;
    scored.push([inName * 10 - c.full_name.split(" > ").length, i]);
  });
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, limit).map(([, i]) => view(d.cats[i]!));
}

/**
 * Guesses the category from a product's title (and its collections or type, if given):
 * a word in the category's own name counts most, a word in its parents' names a little.
 * "C 2845-05 Premium Black Abaya" → Abayas & Jilbabs.
 */
export function suggestCategories(text: string, limit = 3): TaxonomyCategory[] {
  const d = load();
  const list = words(text);
  const ws = new Set(list);
  if (!ws.size) return [];
  // The last word usually names the product ("Silk Hijab Scarf" is a scarf, not silk).
  const head = list[list.length - 1]!;
  const forPets = [...ws].some((w) => PET.has(w));
  const scored: [number, number][] = [];
  d.cats.forEach((c, i) => {
    if (!forPets && c.full_name.startsWith("Animals & Pet Supplies")) return;
    let s = 0;
    for (const w of ws) {
      if (c.words.has(w)) s += w === head ? 15 : 10;
      else if (c.path.has(w)) s += 2;
    }
    // Every word of the name matched: an exact kind of product, not a broader one.
    if (s >= 10 && [...c.words].every((w) => ws.has(w))) s += 3;
    if (s >= 10) scored.push([s, i]);
  });
  scored.sort(
    (a, b) => b[0] - a[0] || d.cats[a[1]]!.full_name.length - d.cats[b[1]]!.full_name.length,
  );
  return scored.slice(0, limit).map(([, i]) => view(d.cats[i]!));
}
