import { COUNTRY_CODES, currencyExponent, slugify, type WeightUnit } from "@cartforge/validation";
import type { ImportFormat } from "@cartforge/types";
import type { CsvTable } from "./csv";

/**
 * Turns spreadsheets into products, customers and stock counts. Column names are
 * matched loosely ("Variant Price", "variant_price", "Price" all work), so files
 * exported from Shopify, WooCommerce or written by hand import without editing.
 */

export interface ImportIssue {
  /** Spreadsheet row number (the header is row 1). */
  row: number;
  level: "error" | "warning";
  message: string;
}

export interface ColumnUse {
  header: string;
  /** What we read it as, e.g. "Variant price"; null = not used. */
  used_as: string | null;
}

export type SourceFormat = ImportFormat;

/** Header → comparison key: "Variant Compare At Price" → "variantcompareatprice". */
export const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export type FieldSpec = Record<string, { label: string; aliases: string[] }>;

/** Finds the column for each field (first alias that matches wins). */
export function locate<F extends FieldSpec>(headers: string[], spec: F) {
  const keys = headers.map(norm);
  const at = {} as Record<keyof F, number>;
  const used = new Map<number, string>();
  for (const [field, { label, aliases }] of Object.entries(spec)) {
    let idx = -1;
    for (const a of aliases) {
      idx = keys.findIndex((k, i) => k === a && !used.has(i));
      if (idx >= 0) break;
    }
    (at as Record<string, number>)[field] = idx;
    if (idx >= 0) used.set(idx, label);
  }
  return { at, used };
}

export const columnsReport = (headers: string[], used: Map<number, string>): ColumnUse[] =>
  headers.map((header, i) => ({ header, used_as: used.get(i) ?? null }));

// ───────────── Value parsing ─────────────

const TRUE = new Set([
  "true",
  "yes",
  "y",
  "1",
  "on",
  "active",
  "taxable",
  "shopify",
  "subscribed",
  "x",
  "visible",
  "published",
]);
const FALSE = new Set([
  "false",
  "no",
  "n",
  "0",
  "off",
  "none",
  "unsubscribed",
  "not_subscribed",
  "hidden",
  "-1",
]);

export function parseBool(v: string | undefined): boolean | null {
  const s = (v ?? "").trim().toLowerCase();
  if (!s) return null;
  if (TRUE.has(s)) return true;
  if (FALSE.has(s)) return false;
  return null;
}

/**
 * "1,234.50", "Rs 1,234", "1.234,50 €", "AED 550.00" → minor units of `currency`.
 * Returns null for empty, NaN for text that isn't an amount.
 */
export function parseAmount(v: string | undefined, currency: string): number | null {
  let s = (v ?? "").trim();
  if (!s) return null;
  s = s.replace(/[^\d.,-]/g, "");
  if (!/\d/.test(s)) return Number.NaN;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    // The later one is the decimal mark.
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    const decimals = s.length - lastComma - 1;
    const commas = s.split(",").length - 1;
    // "12,50" is a decimal comma; "1,234" or "1,234,567" are thousands.
    s = commas === 1 && decimals > 0 && decimals <= 2 ? s.replace(",", ".") : s.replace(/,/g, "");
  }
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return Number.NaN;
  return Math.round(n * 10 ** currencyExponent(currency));
}

export function parseCount(v: string | undefined): number | null {
  const s = (v ?? "").trim().replace(/[,\s]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : Number.NaN;
}

const splitList = (v: string | undefined, sep = /,/) =>
  (v ?? "")
    .split(sep)
    .map((s) => s.trim())
    .filter(Boolean);

const cut = (v: string | null | undefined, max: number) => {
  const s = (v ?? "").trim();
  return s ? s.slice(0, max) : null;
};

const COUNTRY_BY_NAME = (() => {
  const names = new Intl.DisplayNames(["en"], { type: "region" });
  const map = new Map<string, string>();
  for (let a = 65; a <= 90; a++)
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      const name = names.of(code);
      if (name && name !== code) map.set(norm(name), code);
    }
  // Common alternatives.
  for (const [n, c] of [
    ["usa", "US"],
    ["unitedstatesofamerica", "US"],
    ["uk", "GB"],
    ["greatbritain", "GB"],
    ["england", "GB"],
    ["uae", "AE"],
    ["ksa", "SA"],
    ["saudiarabia", "SA"],
  ] as const)
    map.set(n, c);
  return map;
})();

const KNOWN_COUNTRIES = new Set<string>(COUNTRY_CODES);

/** "PK", "pk", "Pakistan" → "PK"; null when unknown. */
export function countryCode(v: string | undefined): string | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  if (/^[a-z]{2}$/i.test(s)) return KNOWN_COUNTRIES.has(s.toUpperCase()) ? s.toUpperCase() : null;
  return COUNTRY_BY_NAME.get(norm(s)) ?? null;
}

/** Spreadsheet cells sometimes hold "https://a.jpg, https://b.jpg" or "a.jpg ! alt" (WooCommerce). */
const imageUrls = (v: string | undefined) =>
  splitList(v, /[,|\n]/)
    .map((s) => s.split(" ! ")[0]!.trim())
    .filter((s) => /^https?:\/\//i.test(s));

// ───────────── Products ─────────────

const PRODUCT_FIELDS = {
  handle: {
    label: "Handle",
    aliases: ["handle", "urlhandle", "slug", "producthandle", "permalink"],
  },
  title: { label: "Title", aliases: ["title", "name", "productname", "producttitle", "itemname"] },
  body: {
    label: "Description",
    aliases: [
      "bodyhtml",
      "body",
      "description",
      "descriptionhtml",
      "productdescription",
      "longdescription",
    ],
  },
  short: { label: "Short description", aliases: ["shortdescription", "summary", "excerpt"] },
  vendor: { label: "Vendor", aliases: ["vendor", "brand", "manufacturer", "brands"] },
  type: {
    label: "Category",
    aliases: ["type", "producttype", "category", "categories", "productcategory"],
  },
  tags: { label: "Tags", aliases: ["tags", "tag", "producttags", "keywords"] },
  published: {
    label: "Published",
    aliases: ["published", "publishedonlinestore", "visible", "visibility", "visibilityincatalog"],
  },
  status: { label: "Status", aliases: ["status", "productstatus"] },
  seo_title: { label: "SEO title", aliases: ["seotitle", "metatitle", "pagetitle"] },
  seo_description: { label: "SEO description", aliases: ["seodescription", "metadescription"] },
  collections: {
    label: "Collections",
    aliases: ["collections", "collection", "customcollections"],
  },
  option1_name: { label: "Option 1 name", aliases: ["option1name", "attribute1name"] },
  option1_value: {
    label: "Option 1 value",
    aliases: ["option1value", "attribute1values", "attribute1value"],
  },
  option2_name: { label: "Option 2 name", aliases: ["option2name", "attribute2name"] },
  option2_value: {
    label: "Option 2 value",
    aliases: ["option2value", "attribute2values", "attribute2value"],
  },
  option3_name: { label: "Option 3 name", aliases: ["option3name", "attribute3name"] },
  option3_value: {
    label: "Option 3 value",
    aliases: ["option3value", "attribute3values", "attribute3value"],
  },
  sku: { label: "SKU", aliases: ["variantsku", "sku", "itemsku", "productcode", "code"] },
  barcode: {
    label: "Barcode",
    aliases: ["variantbarcode", "barcode", "gtin", "gtinupceanorisbn", "upc", "ean", "isbn"],
  },
  price: {
    label: "Price",
    aliases: ["variantprice", "price", "regularprice", "sellingprice", "unitprice", "retailprice"],
  },
  sale_price: { label: "Sale price", aliases: ["saleprice", "discountprice", "specialprice"] },
  compare_at: {
    label: "Compare-at price",
    aliases: [
      "variantcompareatprice",
      "compareatprice",
      "compareprice",
      "originalprice",
      "msrp",
      "listprice",
      "oldprice",
    ],
  },
  cost: { label: "Cost", aliases: ["costperitem", "variantcost", "cost", "unitcost", "costprice"] },
  qty: {
    label: "Stock",
    aliases: [
      "variantinventoryqty",
      "inventoryqty",
      "inventoryquantity",
      "quantity",
      "qty",
      "stock",
      "inventory",
      "onhand",
      "available",
      "stockquantity",
    ],
  },
  tracker: {
    label: "Track stock",
    aliases: ["variantinventorytracker", "managestock", "trackinventory", "trackquantity"],
  },
  policy: {
    label: "Sell when out of stock",
    aliases: ["variantinventorypolicy", "backordersallowed", "continueselling", "allowbackorders"],
  },
  shipping: {
    label: "Requires shipping",
    aliases: ["variantrequiresshipping", "requiresshipping", "shippingrequired", "physical"],
  },
  taxable: { label: "Taxable", aliases: ["varianttaxable", "taxable", "taxstatus", "chargetax"] },
  grams: { label: "Weight (grams)", aliases: ["variantgrams", "grams", "weightgrams", "weightg"] },
  weight: {
    label: "Weight",
    aliases: [
      "variantweight",
      "weight",
      "weightkg",
      "weightkgs",
      "weightlbs",
      "weightlb",
      "weightoz",
      "productweight",
      "shippingweight",
    ],
  },
  weight_unit: { label: "Weight unit", aliases: ["variantweightunit", "weightunit"] },
  hs_code: {
    label: "HS code",
    aliases: ["varianthscode", "hscode", "harmonizedsystemcode", "hstariffcode", "tariffcode"],
  },
  origin: {
    label: "Country of origin",
    aliases: ["variantcountryoforigin", "countryoforigin", "origincountry", "madein"],
  },
  image: {
    label: "Image",
    aliases: [
      "imagesrc",
      "image",
      "imageurl",
      "images",
      "mainimage",
      "featuredimage",
      "photo",
      "picture",
      "imagelink",
    ],
  },
  image_alt: { label: "Image alt text", aliases: ["imagealttext", "imagealt", "alttext"] },
  variant_image: { label: "Variant image", aliases: ["variantimage"] },
  woo_id: { label: "ID (WooCommerce)", aliases: ["id"] },
  woo_type: { label: "Type (WooCommerce)", aliases: [] as string[] },
  parent: { label: "Parent", aliases: ["parent", "parentsku", "parentid"] },
} satisfies FieldSpec;

export interface VariantDraft {
  row: number;
  values: string[];
  sku: string | null;
  barcode: string | null;
  price_minor: number | null;
  compare_at_minor: number | null;
  cost_minor: number | null;
  qty: number | null;
  track: boolean | null;
  continue_selling: boolean | null;
  image: string | null;
  /** In `weight_unit`; null when the file has none. */
  weight?: number | null;
  weight_unit?: WeightUnit | null;
  hs_code?: string | null;
  country_of_origin?: string | null;
}

export interface ProductDraft {
  row: number;
  handle: string | null;
  title: string;
  body_html: string;
  vendor: string | null;
  category: string | null;
  tags: string[];
  status: "active" | "draft" | "archived" | null;
  seo_title: string | null;
  seo_description: string | null;
  collections: string[];
  requires_shipping: boolean | null;
  taxable: boolean | null;
  options: { name: string; values: string[] }[];
  variants: VariantDraft[];
  images: { src: string; alt: string | null }[];
}

export interface ParsedImport<T> {
  format: SourceFormat;
  columns: ColumnUse[];
  items: T[];
  issues: ImportIssue[];
}

/** Text → HTML for plain descriptions (Shopify's are already HTML). */
const asHtml = (s: string) =>
  /<[a-z][\s\S]*>/i.test(s)
    ? s
    : s
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map(
          (p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>`,
        )
        .join("");

/** "kg", "Kilograms", "lbs"… → a weight unit. */
export function parseWeightUnit(v: string | undefined): WeightUnit | null {
  const k = norm(v ?? "");
  if (["kg", "kgs", "kilo", "kilos", "kilogram", "kilograms"].includes(k)) return "kg";
  if (["g", "gr", "grs", "gram", "grams", "gramme", "grammes"].includes(k)) return "g";
  if (["lb", "lbs", "pound", "pounds"].includes(k)) return "lb";
  if (["oz", "ounce", "ounces"].includes(k)) return "oz";
  return null;
}

export const GRAMS_PER: Record<WeightUnit, number> = {
  kg: 1000,
  g: 1,
  lb: 453.59237,
  oz: 28.349523125,
};
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Products from a CSV. `weightUnit` is the store's unit, used for a weight column that
 * doesn't say its own.
 */
export function parseProducts(
  table: CsvTable,
  currency: string,
  weightUnit: WeightUnit = "kg",
): ParsedImport<ProductDraft> {
  const keys = table.headers.map(norm);
  const woo =
    keys.includes("regularprice") || keys.includes("parent") || keys.includes("attribute1name");
  const spec = structuredClone(PRODUCT_FIELDS) as FieldSpec;
  if (woo) {
    // WooCommerce: "Type" is simple/variable/variation; categories live in "Categories".
    spec.woo_type!.aliases = ["type"];
    spec.type!.aliases = ["categories", "category"];
  }
  // Price columns: WooCommerce "Sale price" is the selling price when set.
  const { at, used } = locate(table.headers, spec);
  const format: SourceFormat = woo
    ? "woocommerce"
    : keys.includes("handle") && (keys.includes("variantprice") || keys.includes("option1name"))
      ? keys.includes("variantinventorytracker") || keys.includes("bodyhtml")
        ? "shopify"
        : "shopsyard"
      : "spreadsheet";

  const issues: ImportIssue[] = [];
  const get = (r: string[], f: keyof typeof PRODUCT_FIELDS) => {
    const i = (at as Record<string, number>)[f]!;
    return i >= 0 ? (r[i] ?? "").trim() : "";
  };
  const money = (r: string[], f: keyof typeof PRODUCT_FIELDS, rowNo: number, label: string) => {
    const v = parseAmount(get(r, f), currency);
    if (Number.isNaN(v)) {
      issues.push({
        row: rowNo,
        level: "warning",
        message: `${label} "${get(r, f)}" isn't an amount; left empty.`,
      });
      return null;
    }
    return v;
  };

  // A weight column named with its unit ("Weight (kg)", WooCommerce) uses that unit.
  const weightAt = (at as Record<string, number>).weight!;
  const headerUnit =
    weightAt >= 0 ? parseWeightUnit(norm(table.headers[weightAt]!).replace(/^weight/, "")) : null;

  /** Weight, HS code and country of origin of one variant row. */
  const shippingOf = (
    r: string[],
    rowNo: number,
    title: string,
  ): Pick<VariantDraft, "weight" | "weight_unit" | "hs_code" | "country_of_origin"> => {
    const out: Pick<VariantDraft, "weight" | "weight_unit" | "hs_code" | "country_of_origin"> = {};
    const unitText = get(r, "weight_unit");
    const rowUnit = parseWeightUnit(unitText);
    if (unitText && !rowUnit)
      issues.push({
        row: rowNo,
        level: "warning",
        message: `${title}: weight unit "${unitText}" not recognised; ${headerUnit ?? weightUnit} used.`,
      });
    const amount = (text: string) => {
      const n = Number(text.replace(",", "."));
      return text !== "" && Number.isFinite(n) && n >= 0 ? n : null;
    };
    const weightText = get(r, "weight");
    const gramsText = get(r, "grams");
    if (weightText) {
      const n = amount(weightText);
      const unit = headerUnit ?? rowUnit ?? weightUnit;
      if (n === null || round3(n) > 1_000_000)
        issues.push({
          row: rowNo,
          level: "warning",
          message: `${title}: weight "${weightText}" isn't a weight; left empty.`,
        });
      else if (n > 0) Object.assign(out, { weight: round3(n), weight_unit: unit });
    } else if (gramsText) {
      // Shopify: "Variant Grams" is always grams; "Variant Weight Unit" is how it's shown.
      const g = amount(gramsText);
      const unit = rowUnit ?? weightUnit;
      if (g === null)
        issues.push({
          row: rowNo,
          level: "warning",
          message: `${title}: weight "${gramsText}" isn't a number of grams; left empty.`,
        });
      else if (g > 0) {
        const w = round3(g / GRAMS_PER[unit]);
        // Too small for the unit (e.g. 0.2 g in kg): keep it in grams.
        Object.assign(
          out,
          w > 0 ? { weight: w, weight_unit: unit } : { weight: round3(g), weight_unit: "g" },
        );
      }
    }
    const hsText = get(r, "hs_code");
    if (hsText) {
      const hs = hsText.replace(/[.\s-]/g, "");
      if (/^\d{6,13}$/.test(hs)) out.hs_code = hs;
      else
        issues.push({
          row: rowNo,
          level: "warning",
          message: `${title}: HS code "${hsText}" should have 6 to 13 digits; left empty.`,
        });
    }
    const originText = get(r, "origin");
    if (originText) {
      const c = countryCode(originText);
      if (c) out.country_of_origin = c;
      else
        issues.push({
          row: rowNo,
          level: "warning",
          message: `${title}: country of origin "${originText}" not recognised; left empty.`,
        });
    }
    return out;
  };

  const products: ProductDraft[] = [];
  const byKey = new Map<string, ProductDraft>();
  const byWooRef = new Map<string, ProductDraft>();
  let last: ProductDraft | null = null;

  const newProduct = (r: string[], rowNo: number): ProductDraft => {
    const status = get(r, "status").toLowerCase();
    const published = parseBool(get(r, "published"));
    const tags = splitList(get(r, "tags"));
    const body = get(r, "body") || get(r, "short");
    return {
      row: rowNo,
      handle: get(r, "handle") ? slugify(get(r, "handle")) || null : null,
      title: get(r, "title"),
      body_html: body ? asHtml(body) : "",
      vendor: cut(get(r, "vendor"), 120),
      category: woo
        ? (splitList(get(r, "type"))[0]?.split(">").pop()?.trim() ?? null)
        : cut(get(r, "type").split(">").pop(), 100),
      tags: [...new Set(tags.map((t) => t.slice(0, 80)))].slice(0, 50),
      status:
        status === "active" || status === "draft" || status === "archived"
          ? status
          : published === false
            ? "draft"
            : published === true
              ? "active"
              : null,
      seo_title: cut(get(r, "seo_title"), 255),
      seo_description: cut(get(r, "seo_description"), 500),
      collections: splitList(get(r, "collections")),
      requires_shipping: parseBool(get(r, "shipping")),
      taxable: woo
        ? get(r, "taxable")
          ? get(r, "taxable").toLowerCase() === "taxable"
          : null
        : parseBool(get(r, "taxable")),
      options: [],
      variants: [],
      images: [],
    };
  };

  const addImage = (p: ProductDraft, src: string, alt: string | null) => {
    if (!p.images.some((i) => i.src === src)) p.images.push({ src, alt });
  };

  table.rows.forEach((r, i) => {
    const rowNo = i + 2;
    const handle = get(r, "handle") ? slugify(get(r, "handle")) : "";
    const title = get(r, "title");
    const wooType = get(r, "woo_type").toLowerCase();

    let p: ProductDraft | null = null;
    if (woo && wooType === "variation") {
      const ref = get(r, "parent");
      p = byWooRef.get(ref) ?? byWooRef.get(ref.replace(/^id:/i, "id:")) ?? null;
      if (!p) {
        issues.push({
          row: rowNo,
          level: "error",
          message: `Variation's parent "${ref}" wasn't found above it; skipped.`,
        });
        return;
      }
    } else if (handle && byKey.has(handle)) {
      p = byKey.get(handle)!;
    } else if (!handle && !title && last) {
      // Shopify-style continuation row (more variants or images) without a handle.
      p = last;
    } else if (
      !handle &&
      title &&
      last &&
      last.title === title &&
      last.options.length > 0 &&
      !woo
    ) {
      // One row per variant, repeated title.
      p = last;
    } else {
      if (!title) {
        issues.push({ row: rowNo, level: "error", message: "No title; row skipped." });
        return;
      }
      p = newProduct(r, rowNo);
      products.push(p);
      if (p.handle) byKey.set(p.handle, p);
      else byKey.set(`row-${rowNo}`, p);
      if (woo) {
        if (get(r, "woo_id")) byWooRef.set(`id:${get(r, "woo_id")}`, p);
        if (get(r, "sku")) byWooRef.set(get(r, "sku"), p);
      }
    }
    last = p;

    // Option names (first row that has them) and values.
    const names = [get(r, "option1_name"), get(r, "option2_name"), get(r, "option3_name")];
    if (!p.options.length && names.some(Boolean)) {
      p.options = names.filter(Boolean).map((name) => ({ name: name.slice(0, 60), values: [] }));
    }
    const rawValues = [get(r, "option1_value"), get(r, "option2_value"), get(r, "option3_value")];

    // Images on any row.
    for (const src of imageUrls(get(r, "image"))) addImage(p, src, cut(get(r, "image_alt"), 500));

    // WooCommerce variable parent: attribute values are lists ("S, M, L"), no variant here.
    if (woo && wooType === "variable") {
      p.options.forEach((o, k) => {
        o.values = splitList(rawValues[k], /\s*[,|]\s*/).slice(0, 50);
      });
      return;
    }

    const isVariantRow =
      rawValues.some(Boolean) ||
      get(r, "sku") ||
      get(r, "price") ||
      get(r, "sale_price") ||
      get(r, "qty") ||
      p.variants.length === 0;
    if (!isVariantRow) return;
    // An image-only continuation row (Shopify) has no variant data at all.
    if (
      !rawValues.some(Boolean) &&
      !get(r, "sku") &&
      !get(r, "price") &&
      !get(r, "qty") &&
      p.variants.length > 0
    )
      return;

    // "Title / Default Title" means a product without options (Shopify).
    const simple =
      p.options.length === 1 &&
      norm(p.options[0]!.name) === "title" &&
      norm(rawValues[0] ?? "") === "defaulttitle";
    if (simple) p.options = [];
    const values = p.options.map((_, k) => (rawValues[k] ?? "").trim().slice(0, 80));
    if (p.options.length && values.some((v) => !v)) {
      issues.push({
        row: rowNo,
        level: "warning",
        message: `${p.title}: a variant is missing an option value; row skipped.`,
      });
      return;
    }
    let price = money(r, "price", rowNo, "Price");
    let compare = money(r, "compare_at", rowNo, "Compare-at price");
    const sale = money(r, "sale_price", rowNo, "Sale price");
    if (sale !== null && (price === null || sale < price)) {
      compare = price;
      price = sale;
    }
    if (compare !== null && price !== null && compare <= price) compare = null;
    const qty = parseCount(get(r, "qty"));
    const shipping = shippingOf(r, rowNo, p.title);
    const tracker = get(r, "tracker");
    const policy = get(r, "policy").toLowerCase();
    p.variants.push({
      row: rowNo,
      values,
      sku: cut(get(r, "sku"), 100),
      barcode: cut(get(r, "barcode").replace(/^'/, ""), 100),
      price_minor: price,
      compare_at_minor: compare,
      cost_minor: money(r, "cost", rowNo, "Cost"),
      qty: Number.isNaN(qty) ? null : qty,
      // Shopify: tracker "shopify" = tracked, empty = not tracked (only when the column exists).
      track:
        ((at as Record<string, number>).tracker ?? -1) >= 0
          ? tracker
            ? (parseBool(tracker) ?? true)
            : false
          : qty !== null && !Number.isNaN(qty)
            ? true
            : null,
      continue_selling: policy
        ? policy === "continue" || policy === "notify" || parseBool(policy) === true
        : null,
      image: imageUrls(get(r, "variant_image"))[0] ?? null,
      ...shipping,
    });
    if (p.requires_shipping === null) p.requires_shipping = parseBool(get(r, "shipping"));
  });

  // Tidy each product: option values from its variants, duplicates, limits.
  const items: ProductDraft[] = [];
  for (const p of products) {
    if (!p.variants.length) {
      p.variants.push({
        row: p.row,
        values: [],
        sku: null,
        barcode: null,
        price_minor: null,
        compare_at_minor: null,
        cost_minor: null,
        qty: null,
        track: null,
        continue_selling: null,
        image: null,
      });
    }
    if (p.options.length) {
      const seen = new Set<string>();
      p.variants = p.variants.filter((v) => {
        const k = v.values.map((x) => x.toLowerCase()).join(" / ");
        if (seen.has(k)) {
          issues.push({
            row: v.row,
            level: "warning",
            message: `${p.title}: "${v.values.join(" / ")}" is listed twice; the first is used.`,
          });
          return false;
        }
        seen.add(k);
        return true;
      });
      p.options.forEach((o, k) => {
        for (const v of p.variants) {
          const val = v.values[k]!;
          if (!o.values.some((x) => x.toLowerCase() === val.toLowerCase())) o.values.push(val);
        }
      });
      if (p.options.length > 3) {
        issues.push({
          row: p.row,
          level: "error",
          message: `${p.title}: more than 3 options; skipped.`,
        });
        continue;
      }
      if (p.options.some((o) => o.values.length > 50) || p.variants.length > 100) {
        issues.push({
          row: p.row,
          level: "error",
          message: `${p.title}: more than 100 variants (or 50 values in one option); skipped.`,
        });
        continue;
      }
    } else if (p.variants.length > 1) {
      issues.push({
        row: p.row,
        level: "warning",
        message: `${p.title}: several rows without option values; only the first is used.`,
      });
      p.variants = p.variants.slice(0, 1);
    }
    if (p.title.length > 200) {
      issues.push({
        row: p.row,
        level: "warning",
        message: `"${p.title.slice(0, 40)}…": title shortened to 200 characters.`,
      });
      p.title = p.title.slice(0, 200);
    }
    if (p.variants.every((v) => v.price_minor === null)) {
      issues.push({
        row: p.row,
        level: "warning",
        message: `${p.title}: no price, so it's saved as a draft.`,
      });
      p.status = "draft";
    }
    p.images = p.images.slice(0, 20);
    items.push(p);
  }
  return { format, columns: columnsReport(table.headers, used), items, issues };
}

// ───────────── Customers ─────────────

const CUSTOMER_FIELDS = {
  email: { label: "Email", aliases: ["email", "emailaddress", "customeremail", "mail"] },
  first_name: {
    label: "First name",
    aliases: ["firstname", "fname", "givenname", "defaultaddressfirstname"],
  },
  last_name: {
    label: "Last name",
    aliases: ["lastname", "lname", "surname", "familyname", "defaultaddresslastname"],
  },
  name: { label: "Name", aliases: ["name", "fullname", "customername", "customer"] },
  phone: {
    label: "Phone",
    aliases: [
      "phone",
      "phonenumber",
      "mobile",
      "mobilenumber",
      "cell",
      "telephone",
      "tel",
      "whatsapp",
    ],
  },
  marketing: {
    label: "Accepts email marketing",
    aliases: [
      "acceptsemailmarketing",
      "acceptsmarketing",
      "emailmarketing",
      "marketing",
      "subscribed",
      "newsletter",
      "optin",
      "marketingoptin",
    ],
  },
  tags: { label: "Tags", aliases: ["tags", "tag", "labels"] },
  note: { label: "Note", aliases: ["note", "notes", "comment", "comments"] },
  company: { label: "Company", aliases: ["defaultaddresscompany", "company", "companyname"] },
  address1: {
    label: "Address",
    aliases: [
      "defaultaddressaddress1",
      "address1",
      "address",
      "street",
      "streetaddress",
      "addressline1",
      "billingaddress1",
    ],
  },
  address2: {
    label: "Address line 2",
    aliases: ["defaultaddressaddress2", "address2", "addressline2", "apartment", "billingaddress2"],
  },
  city: { label: "City", aliases: ["defaultaddresscity", "city", "town", "billingcity"] },
  region: {
    label: "Province / state",
    aliases: [
      "defaultaddressprovincecode",
      "provincecode",
      "province",
      "state",
      "statecode",
      "region",
      "county",
      "billingstate",
    ],
  },
  country: {
    label: "Country",
    aliases: [
      "defaultaddresscountrycode",
      "countrycode",
      "country",
      "countryname",
      "billingcountry",
    ],
  },
  zip: {
    label: "Postal code",
    aliases: ["defaultaddresszip", "zip", "zipcode", "postalcode", "postcode", "billingpostcode"],
  },
  address_phone: { label: "Address phone", aliases: ["defaultaddressphone", "billingphone"] },
} satisfies FieldSpec;

export interface CustomerDraft {
  row: number;
  email: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  accepts_marketing: boolean | null;
  tags: string[];
  note: string | null;
  address: {
    first_name: string | null;
    last_name: string;
    company: string | null;
    address1: string;
    address2: string | null;
    city: string;
    region: string | null;
    postal_code: string | null;
    country: string;
    phone: string | null;
  } | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseCustomers(table: CsvTable): ParsedImport<CustomerDraft> {
  const { at, used } = locate(table.headers, CUSTOMER_FIELDS);
  const keys = table.headers.map(norm);
  const format: SourceFormat =
    keys.includes("defaultaddressaddress1") ||
    keys.includes("acceptsemailmarketing") ||
    keys.includes("totalorders")
      ? "shopify"
      : keys.includes("billingaddress1")
        ? "woocommerce"
        : "spreadsheet";
  const issues: ImportIssue[] = [];
  const get = (r: string[], f: keyof typeof CUSTOMER_FIELDS) => {
    const i = (at as Record<string, number>)[f]!;
    return i >= 0 ? (r[i] ?? "").trim() : "";
  };
  const items: CustomerDraft[] = [];
  const seen = new Map<string, CustomerDraft>();
  table.rows.forEach((r, i) => {
    const rowNo = i + 2;
    const email = get(r, "email").toLowerCase();
    if (!email) {
      issues.push({
        row: rowNo,
        level: "error",
        message: "No email; customers need an email address. Row skipped.",
      });
      return;
    }
    if (!EMAIL.test(email) || email.length > 254) {
      issues.push({
        row: rowNo,
        level: "error",
        message: `"${email}" isn't a valid email; row skipped.`,
      });
      return;
    }
    let first = cut(get(r, "first_name"), 100);
    let lastName = cut(get(r, "last_name"), 100);
    if (!first && !lastName && get(r, "name")) {
      const parts = get(r, "name").split(/\s+/);
      lastName = cut(parts.length > 1 ? parts.slice(1).join(" ") : parts[0], 100);
      first = parts.length > 1 ? cut(parts[0], 100) : null;
    }
    const phone = (get(r, "phone") || get(r, "address_phone")).replace(/^'/, "");
    const country = countryCode(get(r, "country"));
    if (get(r, "country") && !country)
      issues.push({
        row: rowNo,
        level: "warning",
        message: `Country "${get(r, "country")}" not recognised; address left out.`,
      });
    const address =
      get(r, "address1") && get(r, "city") && country
        ? {
            first_name: first,
            last_name: lastName ?? first ?? email.split("@")[0]!,
            company: cut(get(r, "company"), 120),
            address1: get(r, "address1").slice(0, 200),
            address2: cut(get(r, "address2"), 200),
            city: get(r, "city").slice(0, 100),
            region: cut(get(r, "region"), 100),
            postal_code: cut(get(r, "zip").replace(/^'/, ""), 20),
            country,
            phone: cut(get(r, "address_phone") || phone, 30),
          }
        : null;
    const draft: CustomerDraft = {
      row: rowNo,
      email,
      first_name: first,
      last_name: lastName,
      phone: /^\+?[0-9 ()./-]{6,25}$/.test(phone) ? phone : null,
      accepts_marketing: parseBool(get(r, "marketing")),
      tags: [...new Set(splitList(get(r, "tags")).map((t) => t.slice(0, 40)))].slice(0, 20),
      note: cut(get(r, "note"), 2000),
      address,
    };
    if (phone && !draft.phone)
      issues.push({
        row: rowNo,
        level: "warning",
        message: `Phone "${phone}" doesn't look like a phone number; left out.`,
      });
    const dup = seen.get(email);
    if (dup) {
      issues.push({
        row: rowNo,
        level: "warning",
        message: `${email} appears more than once; the first row is used.`,
      });
      return;
    }
    seen.set(email, draft);
    items.push(draft);
  });
  return { format, columns: columnsReport(table.headers, used), items, issues };
}

// ───────────── Inventory ─────────────

const INVENTORY_FIELDS = {
  sku: { label: "SKU", aliases: ["sku", "variantsku", "itemsku"] },
  handle: { label: "Handle", aliases: ["handle", "producthandle", "urlhandle"] },
  title: { label: "Title", aliases: ["title", "producttitle", "name", "product"] },
  option1: { label: "Option 1 value", aliases: ["option1value"] },
  option2: { label: "Option 2 value", aliases: ["option2value"] },
  option3: { label: "Option 3 value", aliases: ["option3value"] },
  variant: { label: "Variant", aliases: ["variant", "varianttitle"] },
  location: { label: "Location", aliases: ["location"] },
  on_hand_new: { label: "On hand (new)", aliases: ["onhandnew"] },
  on_hand: {
    label: "On hand",
    aliases: ["onhand", "onhandcurrent", "variantinventoryqty", "inventoryqty"],
  },
  available: {
    label: "Available",
    aliases: [
      "available",
      "availablenoteditable",
      "quantity",
      "qty",
      "stock",
      "inventory",
      "stockquantity",
      "count",
    ],
  },
} satisfies FieldSpec;

export interface InventoryDraft {
  row: number;
  sku: string | null;
  handle: string | null;
  title: string | null;
  values: string[];
  /** The location named in the file, if any. */
  location: string | null;
  /** Resolved against the store's locations when the file is previewed. */
  location_id?: string;
  location_name?: string;
  /** Set the count to this… */
  quantity: number;
  /** …as on hand (true) or as available to sell (false; held items are added back). */
  is_on_hand: boolean;
}

export function parseInventory(table: CsvTable): ParsedImport<InventoryDraft> {
  const { at, used } = locate(table.headers, INVENTORY_FIELDS);
  const keys = table.headers.map(norm);
  const format: SourceFormat =
    keys.includes("onhandnew") || keys.includes("committednoteditable") ? "shopify" : "spreadsheet";
  const issues: ImportIssue[] = [];
  const get = (r: string[], f: keyof typeof INVENTORY_FIELDS) => {
    const i = (at as Record<string, number>)[f]!;
    return i >= 0 ? (r[i] ?? "").trim() : "";
  };
  const merged = new Map<string, InventoryDraft>();
  table.rows.forEach((r, i) => {
    const rowNo = i + 2;
    const sku = get(r, "sku") || null;
    const handle = get(r, "handle") ? slugify(get(r, "handle")) : null;
    const values = get(r, "variant")
      ? get(r, "variant")
          .split(" / ")
          .map((s) => s.trim())
      : [get(r, "option1"), get(r, "option2"), get(r, "option3")].filter(Boolean);
    const simpleValues = values.length === 1 && norm(values[0]!) === "defaulttitle" ? [] : values;
    const pick = get(r, "on_hand_new")
      ? { v: get(r, "on_hand_new"), on: true }
      : get(r, "on_hand")
        ? { v: get(r, "on_hand"), on: true }
        : get(r, "available")
          ? { v: get(r, "available"), on: false }
          : null;
    if (!pick) return; // nothing to change on this row
    const n = parseCount(pick.v);
    if (n === null || Number.isNaN(n)) {
      issues.push({
        row: rowNo,
        level: "error",
        message: `"${pick.v}" isn't a number; row skipped.`,
      });
      return;
    }
    if (!sku && !handle) {
      issues.push({
        row: rowNo,
        level: "error",
        message: "Needs a SKU or a handle to find the item; row skipped.",
      });
      return;
    }
    const location = cut(get(r, "location"), 120);
    const key = `${
      sku ? `sku:${sku.toLowerCase()}` : `h:${handle}:${simpleValues.join("/").toLowerCase()}`
    }@${(location ?? "").toLowerCase()}`;
    if (merged.has(key)) {
      issues.push({
        row: rowNo,
        level: "warning",
        message: "This item is listed twice for the same location; the first row is used.",
      });
      return;
    }
    merged.set(key, {
      row: rowNo,
      sku,
      handle,
      title: get(r, "title") || null,
      values: simpleValues,
      location,
      quantity: n,
      is_on_hand: pick.on,
    });
  });
  return {
    format,
    columns: columnsReport(table.headers, used),
    items: [...merged.values()],
    issues,
  };
}
