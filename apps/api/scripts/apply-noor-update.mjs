#!/usr/bin/env node
/**
 * Brings a store that already uses the Noor theme up to the December update,
 * through the admin API, without re-adding the theme (logo, banners, menus and
 * every text the merchant changed are kept):
 *
 *  - Theme: soft "50% off" sale labels beside the price, copper sale color,
 *    Cormorant Garamond + Montserrat Light, the new search panel (popular
 *    collections, New in), "We offer price match" instead of "Loved by our
 *    customers", and the size guide panel with the chart in inches. Copy that
 *    still mentions XS–2XL is updated when it is the original wording.
 *  - Products: abayas with options Size (XS…2XL) × Length (52"…60") become one
 *    option, Size 52"…60" (inches only). Prices are kept.
 *
 *   STORE=fajr-fashion EMAIL=you@example.com node apps/api/scripts/apply-noor-update.mjs
 *
 * On the server (see docs/DEPLOY-SERVER.md):
 *   cd /opt/shopsyard && docker compose pull api
 *   docker compose run --rm -it --no-deps --entrypoint node \
 *     -e CF_API=https://shopsyard.com -e STORE=fajr-fashion -e EMAIL=you@example.com \
 *     api apps/api/scripts/apply-noor-update.mjs
 *
 * Options: DRY_RUN=1 shows what would change. PUBLISH=0 saves the theme without
 * publishing it (check it in the editor, then publish). SKIP_THEME=1 or
 * SKIP_PRODUCTS=1 does only the other part. FORCE_STOCK=1 also converts products
 * whose sizes have stock counted (the new sizes start at 0 in stock).
 * Safe to re-run: what's already done is left alone.
 */
import { createInterface } from "node:readline";

const API = (process.env.CF_API ?? "https://shopsyard.com").replace(/\/+$/, "");
const ORIGIN =
  process.env.CF_ORIGIN ?? (API.includes("localhost:4000") ? "http://localhost:3000" : API);
const DRY_RUN = process.env.DRY_RUN === "1";
const PUBLISH = process.env.PUBLISH !== "0";
const FORCE_STOCK = process.env.FORCE_STOCK === "1";

function fail(msg) {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
}
for (const k of ["STORE", "EMAIL"])
  if (!process.env[k]) fail(`Set ${k}. See the top of this file for an example.`);

function ask(question, hidden) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden)
      rl._writeToOutput = (s) => {
        if (s.includes(question)) rl.output.write(s);
      };
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer.trim());
    });
  });
}

let cookie = "";
let csrf = "";
let storeId = "";

function keepCookies(res) {
  const cookies = res.headers.getSetCookie().map((c) => c.split(";")[0]);
  if (!cookies.length) return;
  cookie = cookies.join("; ");
  csrf = cookies.find((c) => c.startsWith("cf_csrf="))?.split("=")[1] ?? csrf;
}

async function post(path, body) {
  const res = await fetch(`${API}/api/v1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, cookie },
    body: JSON.stringify(body),
  });
  return { res, json: await res.json().catch(() => ({})) };
}

async function login(email) {
  const password = await ask(`Password for ${email}: `, true);
  let { res, json } = await post("/auth/login", { email, password });
  if (res.status === 401) fail(`Wrong email or password for ${email} on ${API}.`);
  if (!res.ok) fail(`Sign-in failed (${res.status}): ${json.error?.message ?? ""}`);
  if (json.data?.mfa_required) {
    const code = await ask("Two-factor code: ", false);
    ({ res, json } = await post("/auth/login/mfa", { mfa_token: json.data.mfa_token, code }));
    if (!res.ok) fail(`Two-factor sign-in failed (${res.status}): ${json.error?.message ?? ""}`);
  }
  keepCookies(res);
  if (!csrf) fail("Signed in, but no session came back.");
}

async function call(method, path, body) {
  const headers = { cookie, origin: ORIGIN };
  if (storeId) headers["x-store-id"] = storeId;
  if (method !== "GET") headers["x-csrf-token"] = csrf;
  if (body !== undefined) headers["content-type"] = "application/json";
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}/api/v1${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) return json;
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      continue;
    }
    const err = new Error(
      `${method} ${path} → ${res.status} ${JSON.stringify(json.error ?? json)}`,
    );
    err.status = res.status;
    throw err;
  }
}

const say = (s) => console.log(DRY_RUN ? `${s} (dry run)` : s);

// ───────────── Theme ─────────────

const SIZE_CHART = [
  "Size | Your height | Shoulder to floor",
  '52" | 4\'10" – 5\'0" | 52 in · 132 cm',
  '54" | 5\'0" – 5\'2" | 54 in · 137 cm',
  '56" | 5\'2" – 5\'4" | 56 in · 142 cm',
  '58" | 5\'4" – 5\'6" | 58 in · 147 cm',
  '60" | 5\'6" – 5\'8" | 60 in · 152 cm',
].join("\n");

const SETTINGS = {
  sale_color: "#8c5539",
  sale_badge_tone: "soft",
  card_sale_badge_position: "inline",
  card_label_position: "bottom",
  label_shape: "square",
  heading_font: "cormorant",
  body_font: "montserrat",
  heading_weight: "400",
  body_weight: "300",
  heading_case: "normal",
};

const HEADER = {
  search_popular_heading: "Popular searches",
  search_popular: [
    "black-abayas",
    "premium-abayas",
    "dantel-abayas",
    "printed-abayas",
    "oud-and-coffee",
  ],
  search_new_heading: "New in",
  search_new_collection: "new-in",
};

const PRICE = {
  note: "",
  price_match: true,
  price_match_label: "We offer price match",
  price_match_text:
    "<p>Seen this abaya for less at another authorised UAE retailer? We'll match the price.</p><ul><li>Send us a link or a photo of the lower price, before or within 7 days of your order.</li><li>The item must be the same style, fabric and size, in stock and sold in the UAE.</li><li>Excludes marketplace sellers, clearance, bundle and member-only prices.</li></ul><p>Speak to a stylist and we'll take care of it.</p>",
};

const PICKER = {
  size_guide_label: "Size guide",
  size_guide_popup: true,
  size_guide_heading: "Size guide",
  size_guide_chart: SIZE_CHART,
  size_guide_text:
    "<p><strong>How to measure:</strong> stand straight without shoes and measure from the top of your shoulder, beside the neck, down to the floor. Choose the size closest to that length.</p><p>Wearing heels? Add 1 to 2 inches. Between sizes? Choose the longer one: we can take it up for you.</p>",
};

/** The original Noor wording → the inches wording. Edited text is left alone. */
const COPY = [
  [
    "<p>Choose your size from XS to 2XL and your length from 52 to 60 inches. Pockets, side zips and nursing-friendly buttons can be added on request.</p>",
    "<p>Every abaya is sized in inches, from 52 to 60, measured from shoulder to floor. Pockets, side zips and nursing-friendly buttons can be added on request.</p>",
  ],
  [
    "<p>Relaxed fit with an open front. Choose your usual size and your length from shoulder to floor without shoes. Not sure? Speak to us and we'll help you choose.</p>",
    "<p>Relaxed fit with an open front. Sizes are in inches: the length from your shoulder to the floor, without shoes. See the size guide, or speak to us and we'll help you choose.</p>",
  ],
  ["How do I choose my length?", "How do I choose my size?"],
  [
    "<p>Measure from the top of your shoulder to the floor, without shoes. Most customers choose between 54 and 58 inches.</p>",
    "<p>Our sizes are in inches: measure from the top of your shoulder to the floor, without shoes, and choose the closest size. Most customers choose between 54 and 58 inches. The size guide on every product has the full chart.</p>",
  ],
];

function setAll(target, values, changes, where) {
  for (const [k, v] of Object.entries(values)) {
    if (JSON.stringify(target[k]) === JSON.stringify(v)) continue;
    changes.push(`${where}: ${k}`);
    target[k] = v;
  }
}

function sectionsOf(data) {
  const out = [];
  for (const list of Object.values(data.groups ?? {})) out.push(...list);
  for (const list of Object.values(data.templates ?? {})) out.push(...list);
  return out;
}

function updateTheme(data) {
  const changes = [];
  data.settings ??= {};
  setAll(data.settings, SETTINGS, changes, "Theme settings");
  for (const s of sectionsOf(data)) {
    if (s.type === "header") {
      // Keep collections the merchant already chose for the panel.
      const wanted = { ...HEADER };
      if (Array.isArray(s.settings.search_popular) && s.settings.search_popular.length)
        delete wanted.search_popular;
      if (s.settings.search_new_collection) delete wanted.search_new_collection;
      setAll(s.settings, wanted, changes, "Header");
    }
    for (const b of s.blocks ?? []) {
      if (s.type === "main_product" && b.type === "price") {
        const wanted = { ...PRICE };
        // Only replace the old note; a note the merchant wrote stays.
        if (b.settings.note && b.settings.note !== "Loved by our customers") delete wanted.note;
        setAll(b.settings, wanted, changes, "Product page: price");
      }
      if (s.type === "main_product" && b.type === "variant_picker") {
        const wanted = { ...PICKER };
        if (b.settings.size_guide_label) delete wanted.size_guide_label;
        setAll(b.settings, wanted, changes, "Product page: size guide");
      }
      for (const [k, v] of Object.entries(b.settings ?? {})) {
        if (typeof v !== "string") continue;
        let next = v;
        for (const [from, to] of COPY) next = next.split(from).join(to);
        if (next !== v) {
          b.settings[k] = next;
          changes.push(`Text in “${s.type}” (${b.type})`);
        }
      }
    }
  }
  return changes;
}

async function doTheme() {
  const themes = (await call("GET", "/themes")).data;
  const live = themes.find((t) => t.role === "live");
  if (!live) fail("This store has no live theme.");
  if (live.preset !== "noor")
    console.log(`! The live theme “${live.name}” wasn't made from Noor; updating it anyway.`);
  const theme = (await call("GET", `/themes/${live.id}`)).data;
  const changes = updateTheme(theme.data);
  if (!changes.length) return say(`Theme “${live.name}”: already up to date.`);
  for (const c of [...new Set(changes)]) console.log(`  · ${c}`);
  if (DRY_RUN) return say(`Theme “${live.name}”: ${changes.length} changes`);
  try {
    await call("PUT", `/themes/${live.id}/data`, { data: theme.data });
  } catch (e) {
    if (e.status === 422 || e.status === 400)
      fail(
        `The server doesn't know the new settings yet: it is still on the old version.\n  Update it first (docker compose pull && docker compose up -d), then run this again.\n  ${e.message}`,
      );
    throw e;
  }
  if (PUBLISH) {
    await call("POST", `/themes/${live.id}/publish`, {});
    say(`Theme “${live.name}”: updated and published.`);
  } else say(`Theme “${live.name}”: saved, not published (Online store → Themes → Customize).`);
}

// ───────────── Products ─────────────

const LETTER_SIZES = new Set(["xxs", "xs", "s", "m", "l", "xl", "xxl", "2xl", "3xl", "4xl"]);
const INCHES = /^\d{2}(\.\d)?\s*("|”|in|inch|inches)?$/i;

async function allProducts() {
  const out = [];
  for (let page = 1; ; page++) {
    const r = await call("GET", `/products?page=${page}&page_size=100`);
    out.push(...r.data);
    if (!r.meta || page >= r.meta.total_pages) return out;
  }
}

async function doProducts() {
  const list = await allProducts();
  let converted = 0;
  const skipped = [];
  for (const item of list) {
    const p = (await call("GET", `/products/${item.id}`)).data;
    const names = p.options.map((o) => o.name.toLowerCase());
    const size = p.options.find((o) => o.name.toLowerCase() === "size");
    const length = p.options.find((o) => o.name.toLowerCase() === "length");
    if (!size || !length || names.length !== 2) continue; // not the old abaya shape
    if (!size.values.every((v) => LETTER_SIZES.has(v.value.toLowerCase()))) continue;
    if (!length.values.every((v) => INCHES.test(v.value))) {
      skipped.push(`${p.title}: lengths aren't all in inches`);
      continue;
    }
    const prices = new Set(p.variants.map((v) => `${v.price_minor}/${v.compare_at_minor}`));
    if (prices.size > 1) {
      skipped.push(`${p.title}: sizes have different prices (change it by hand)`);
      continue;
    }
    const stocked = p.variants.some((v) => v.inventory_tracking && (v.inventory?.on_hand ?? 0) > 0);
    if (stocked && !FORCE_STOCK) {
      skipped.push(`${p.title}: has stock counted per size (FORCE_STOCK=1 to convert anyway)`);
      continue;
    }
    const values = [...length.values].sort((a, b) => a.position - b.position).map((v) => v.value);
    if (DRY_RUN) {
      say(`  ${p.title}: ${p.variants.length} sizes → ${values.join(", ")}`);
    } else {
      await call("PUT", `/products/${p.id}/options`, {
        options: [{ name: "Size", values }],
        confirm_removals: true,
      });
      console.log(`  ✓ ${p.title}: ${values.join(", ")}`);
    }
    converted++;
  }
  say(`Products: ${converted} converted to inch sizes, ${skipped.length} skipped.`);
  for (const s of skipped) console.log(`  – ${s}`);
}

// ───────────── Run ─────────────

const email = process.env.EMAIL.trim().toLowerCase();
await login(email);
const me = (await call("GET", "/auth/me")).data;
const store = me.stores.find((s) => s.store_handle === process.env.STORE);
if (!store) {
  const mine = me.stores.map((s) => s.store_handle).join(", ") || "none";
  fail(`${email} has no store "${process.env.STORE}" on ${API}. Their stores: ${mine}.`);
}
storeId = store.store_id;
console.log(`\n${store.store_name} on ${API}${DRY_RUN ? " — dry run, nothing is changed" : ""}\n`);
if (process.env.SKIP_THEME !== "1") await doTheme();
if (process.env.SKIP_PRODUCTS !== "1") await doProducts();
console.log("\nDone.");
