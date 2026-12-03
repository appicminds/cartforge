#!/usr/bin/env node
/**
 * Gives a store's live theme the new product page layout (Foundry's "Product information"
 * blocks: highlights, savings, delivery estimate, buy it now, trust badges, tabs…) through
 * the real admin API. A copy of the current theme is kept first ("Backup …"), so it can be
 * published again from Online store → Themes if anything looks wrong.
 *
 * Usage (the password is asked for and never shown):
 *
 *   STORE=silsilastudio EMAIL=you@example.com node apps/api/scripts/apply-product-template.mjs
 *
 * Options (environment variables):
 *   CF_API         Site address. Default https://cartforge-app.vercel.app
 *   DRY_RUN=1      Show the new block list; change nothing
 *   NO_PUBLISH=1   Save the change as a draft of the live theme (preview it in the editor)
 *   WHATSAPP       WhatsApp number for the "WhatsApp help" block, e.g. 923001234567
 *   ORDER_NOUN     Who ordered, e.g. "women" ("312 women have ordered this"). Default "people"
 *   WHERE          Delivery area, e.g. "anywhere in Pakistan"
 *   SIZE_GUIDE     A page with your size chart, e.g. /pages/size-guide (opens in a window)
 *   COD=1          "Buy it now" selects cash on delivery at checkout (label "… - Cash on Delivery")
 *   HEADING_FONT, BODY_FONT, PRIMARY_COLOR, SALE_COLOR   Optional look changes, e.g.
 *                  BODY_FONT=jost HEADING_FONT=jost PRIMARY_COLOR=#5e2f57 SALE_COLOR=#7a1e2c
 *   PASSWORD       Skip the prompt (avoid: it ends up in shell history)
 *
 * Kept from the current page: the section's settings (colour scheme, gallery side), and any
 * extra blocks you added (text, icon with text, share, your own tabs).
 */
import { createInterface } from "node:readline";
import { PRESETS } from "@cartforge/theme-engine";

const API = (process.env.CF_API ?? "https://cartforge-app.vercel.app").replace(/\/+$/, "");
const ORIGIN =
  process.env.CF_ORIGIN ?? (API.includes("localhost:4000") ? "http://localhost:3000" : API);
const DRY_RUN = process.env.DRY_RUN === "1";

function fail(msg) {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
}
for (const k of ["STORE", "EMAIL"])
  if (!process.env[k]) fail(`Set ${k}. See the top of this file for an example.`);

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.includes(question)) rl.output.write(s);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

let cookie = "";
let csrf = "";
let storeId = "";

async function login(email, password) {
  const res = await fetch(`${API}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email, password }),
  });
  if (res.status === 401) fail(`Wrong email or password for ${email}.`);
  if (!res.ok) fail(`Sign-in failed (${res.status}).`);
  const cookies = res.headers.getSetCookie().map((c) => c.split(";")[0]);
  cookie = cookies.join("; ");
  csrf = cookies.find((c) => c.startsWith("cf_csrf=")).split("=")[1];
}

async function call(method, path, body) {
  const headers = { cookie, origin: ORIGIN, "x-store-id": storeId };
  if (method !== "GET") headers["x-csrf-token"] = csrf;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${API}/api/v1${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) fail(`${method} ${path} → ${res.status} ${JSON.stringify(json.error ?? json)}`);
  return json.data;
}

async function findStore(handle) {
  const res = await fetch(`${API}/api/v1/storefront/resolve?handle=${encodeURIComponent(handle)}`);
  if (!res.ok) fail(`No store called "${handle}".`);
  return (await res.json()).data.store_id;
}

/** The new layout's blocks, with the options given on the command line. */
function newBlocks() {
  const foundry = PRESETS.find((p) => p.key === "foundry").build();
  const main = foundry.templates.product.find((s) => s.type === "main_product");
  return main.blocks.map((b) => {
    const s = { ...b.settings };
    if (b.type === "whatsapp" && process.env.WHATSAPP) s.number = process.env.WHATSAPP;
    if (b.type === "social_proof" && process.env.ORDER_NOUN) s.noun = process.env.ORDER_NOUN;
    if (b.type === "delivery_estimate" && process.env.WHERE) s.where = process.env.WHERE;
    if (b.type === "variant_picker" && process.env.SIZE_GUIDE)
      s.size_guide = process.env.SIZE_GUIDE;
    if (b.type === "buy_buttons" && process.env.COD === "1") {
      s.buy_now_cod = true;
      s.buy_now_label = "Buy it now - Cash on Delivery";
      s.buy_now_note = "pay when it arrives, open the parcel first";
      s.buy_now_color = "sale";
    }
    return { ...b, settings: s };
  });
}

async function main() {
  storeId = await findStore(process.env.STORE);
  const password = process.env.PASSWORD ?? (await askHidden(`Password for ${process.env.EMAIL}: `));
  await login(process.env.EMAIL, password);

  const themes = await call("GET", "/themes");
  const live = themes.find((t) => t.role === "live");
  if (!live) fail("This store has no live theme yet. Open the storefront once, then run again.");
  const detail = await call("GET", `/themes/${live.id}`);
  const data = structuredClone(detail.data);

  const product = data.templates.product ?? [];
  const section = product.find((s) => s.type === "main_product");
  if (!section) fail("The live theme has no product information section.");

  const fresh = newBlocks();
  const known = new Set(fresh.map((b) => b.type));
  // Keep blocks the merchant added that the new layout doesn't include.
  const extra = section.blocks.filter((b) => !known.has(b.type) && b.type !== "vendor");
  const used = new Set(fresh.map((b) => b.id));
  for (const b of extra) {
    if (used.has(b.id)) b.id = `${b.id}-old`;
  }
  section.blocks = [...fresh, ...extra];
  section.settings = { ...section.settings, image_badges: true };

  const look = {
    heading_font: process.env.HEADING_FONT,
    body_font: process.env.BODY_FONT,
    primary_color: process.env.PRIMARY_COLOR,
    sale_color: process.env.SALE_COLOR,
  };
  for (const [k, v] of Object.entries(look)) if (v) data.settings[k] = v;

  console.log(`\nLive theme: ${live.name}`);
  console.log("New product page blocks:");
  for (const b of section.blocks) console.log(`  • ${b.type}`);
  const changedLook = Object.entries(look).filter(([, v]) => v);
  if (changedLook.length)
    console.log(`Look: ${changedLook.map(([k, v]) => `${k}=${v}`).join(", ")}`);
  if (DRY_RUN) {
    console.log("\nDry run: nothing changed.");
    return;
  }

  const backup = await call("POST", `/themes/${live.id}/duplicate`, {});
  await call("PATCH", `/themes/${backup.id}`, {
    name: `Backup ${new Date().toISOString().slice(0, 10)} — ${live.name}`.slice(0, 80),
  });
  console.log("\n✔ Kept a copy of the current theme (named “Backup …” in Online store → Themes)");

  const saved = await call("PUT", `/themes/${live.id}/data`, { data });
  const contrast = Object.entries(saved?.contrast ?? {}).filter(([, v]) => v.length);
  if (contrast.length)
    console.log(
      `Note: some colours are hard to read in ${contrast.map(([k]) => k).join(", ")} — check them in the editor.`,
    );
  if (process.env.NO_PUBLISH === "1") {
    console.log("✔ Saved as a draft. Preview it in Online store → Customize, then publish.");
    return;
  }
  await call("POST", `/themes/${live.id}/publish`, {});
  console.log("✔ Published. Product pages show the new layout now.");
}

main().catch((err) => fail(err.message));
