#!/usr/bin/env node
/**
 * Copies a store's look from one ShopsYard site (or store) to another, through
 * the admin API: the live theme with every section, setting and picture (logo,
 * banners…), menus, pages, and blogs with their posts. Run it after
 * move-products.mjs, so the products and collections the theme points to exist.
 *
 *   FROM_API=https://cartforge-app.vercel.app TO_API=https://shopsyard.com \
 *   FROM_STORE=silsilastudio FROM_EMAIL=… TO_STORE=silsilastudio TO_EMAIL=… \
 *   node apps/api/scripts/copy-store-design.mjs
 *
 * Options: DRY_RUN=1 lists what would happen. PUBLISH=0 leaves the copied theme
 * unpublished so you can check it first (Online store → Themes).
 * Not copied: payment, shipping and tax settings (secrets can't be read back,
 * so set those up in the new admin), orders and customers.
 *
 * Safe to re-run: pages, blogs, posts and menus are matched by handle and
 * updated; pictures already uploaded in this run are reused.
 */
import { createInterface } from "node:readline";

const API = (process.env.CF_API ?? "https://cartforge-app.vercel.app").replace(/\/+$/, "");
const FROM_API = (process.env.FROM_API ?? API).replace(/\/+$/, "");
const TO_API = (process.env.TO_API ?? API).replace(/\/+$/, "");
const DRY_RUN = process.env.DRY_RUN === "1";
const PUBLISH = process.env.PUBLISH !== "0";
const originOf = (api) =>
  process.env.CF_ORIGIN ?? (api.includes("localhost:4000") ? "http://localhost:3000" : api);

function fail(msg) {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
}
for (const k of ["FROM_STORE", "FROM_EMAIL", "TO_STORE", "TO_EMAIL"])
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

class Session {
  constructor(email, api) {
    this.email = email;
    this.api = api;
    this.origin = originOf(api);
    this.cookie = "";
    this.csrf = "";
    this.storeId = "";
  }

  async login(password) {
    const res = await fetch(`${this.api}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: this.origin },
      body: JSON.stringify({ email: this.email, password }),
    });
    if (res.status === 401) fail(`Wrong email or password for ${this.email} on ${this.api}.`);
    if (!res.ok) fail(`Sign-in failed for ${this.email} (${res.status}).`);
    const cookies = res.headers.getSetCookie().map((c) => c.split(";")[0]);
    this.cookie = cookies.join("; ");
    this.csrf = cookies.find((c) => c.startsWith("cf_csrf=")).split("=")[1];
  }

  async useStore(handle) {
    const me = await this.call("GET", "/auth/me", undefined, { noStore: true });
    const s = me.stores.find((x) => x.store_handle === handle);
    if (!s) {
      const mine = me.stores.map((x) => x.store_handle).join(", ") || "none";
      fail(`${this.email} has no store "${handle}" on ${this.api}. Their stores: ${mine}.`);
    }
    this.storeId = s.store_id;
    this.storeName = s.store_name;
  }

  async call(method, path, body, { raw = false, noStore = false } = {}) {
    const headers = { cookie: this.cookie, origin: this.origin };
    if (!noStore) headers["x-store-id"] = this.storeId;
    if (method !== "GET") headers["x-csrf-token"] = this.csrf;
    if (body !== undefined && !raw) headers["content-type"] = "application/json";
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`${this.api}/api/v1${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) return json.data;
      if ((res.status === 429 || res.status >= 500) && attempt < 4) {
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
        continue;
      }
      throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(json.error ?? json)}`);
    }
  }

  /** Every page of a list endpoint (plain lists come back in one go). */
  async all(path) {
    const out = [];
    for (let page = 1; ; page++) {
      const sep = path.includes("?") ? "&" : "?";
      const res = await fetch(`${this.api}/api/v1${path}${sep}page=${page}&page_size=100`, {
        headers: { cookie: this.cookie, origin: this.origin, "x-store-id": this.storeId },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(`GET ${path} → ${res.status} ${JSON.stringify(json.error)}`);
      out.push(...json.data);
      if (!json.meta || page >= json.meta.total_pages) return out;
    }
  }
}

const from = new Session(process.env.FROM_EMAIL.trim().toLowerCase(), FROM_API);
const to = new Session(process.env.TO_EMAIL.trim().toLowerCase(), TO_API);
const say = (s) => console.log(DRY_RUN ? `${s} (dry run)` : s);

// ───────────── Pictures ─────────────

/** Source media id → target media id. */
const mediaMap = new Map();

async function copyMedia(srcId, image) {
  if (mediaMap.has(srcId)) return mediaMap.get(srcId);
  if (DRY_RUN) {
    mediaMap.set(srcId, srcId);
    return srcId;
  }
  const url = new URL(image.url, FROM_API).toString();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Picture download failed (${res.status}): ${url}`);
  const type = res.headers.get("content-type")?.split(";")[0] ?? "image/jpeg";
  const name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "image");
  const form = new FormData();
  form.set("file", new Blob([await res.arrayBuffer()], { type }), name);
  if (image.alt) form.set("alt_text", image.alt);
  const created = await to.call("POST", "/media", form, { raw: true });
  mediaMap.set(srcId, created.id);
  return created.id;
}

/** A copy of `value` with every string equal to a key of `map` replaced. */
function remap(value, map) {
  if (typeof value === "string") return map.get(value) ?? value;
  if (Array.isArray(value)) return value.map((v) => remap(v, map));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remap(v, map)]));
  return value;
}

// ───────────── Main ─────────────

async function main() {
  const where = FROM_API === TO_API ? `on ${FROM_API}` : `from ${FROM_API} to ${TO_API}`;
  console.log(`ShopsYard — copy store design${DRY_RUN ? " (dry run)" : ""} ${where}\n`);
  await from.login(process.env.FROM_PASSWORD ?? (await askHidden(`Password for ${from.email}: `)));
  if (to.email === from.email && to.api === from.api)
    Object.assign(to, { cookie: from.cookie, csrf: from.csrf });
  else await to.login(process.env.TO_PASSWORD ?? (await askHidden(`Password for ${to.email}: `)));
  await from.useStore(process.env.FROM_STORE.trim().toLowerCase());
  await to.useStore(process.env.TO_STORE.trim().toLowerCase());
  if (from.api === to.api && from.storeId === to.storeId)
    fail("FROM_STORE and TO_STORE are the same store.");
  console.log(`From: ${from.storeName}\nTo:   ${to.storeName}\n`);

  // What links and themes point at, matched by handle (ids differ between stores).
  const [srcProducts, dstProducts, srcCols, dstCols, srcCats, dstCats] = await Promise.all([
    from.all("/products?status=draft,active"),
    to.all("/products?status=draft,active"),
    from.all("/collections"),
    to.all("/collections"),
    from.call("GET", "/categories"),
    to.call("GET", "/categories"),
  ]);
  const byKey = (rows, key) => new Map(rows.map((r) => [String(r[key]).toLowerCase(), r]));
  const dstProductByHandle = byKey(dstProducts, "handle");
  const dstColByHandle = byKey(dstCols, "handle");
  const dstColByTitle = byKey(dstCols, "title");
  const dstCatByPath = byKey(dstCats, "path");
  /** Source id → target id, for menu links. */
  const idMap = new Map();
  /** Source handle → target handle where they differ, for theme settings. */
  const handleMap = new Map();
  for (const p of srcProducts) {
    const d = dstProductByHandle.get(p.handle.toLowerCase());
    if (d) idMap.set(p.id, d.id);
  }
  for (const c of srcCols) {
    const d =
      dstColByHandle.get(c.handle.toLowerCase()) ?? dstColByTitle.get(c.title.toLowerCase());
    if (!d) continue;
    idMap.set(c.id, d.id);
    if (d.handle !== c.handle) handleMap.set(c.handle, d.handle);
  }
  for (const c of srcCats) {
    const d = dstCatByPath.get(String(c.path).toLowerCase());
    if (!d) continue;
    idMap.set(c.id, d.id);
    if (c.handle && d.handle && c.handle !== d.handle) handleMap.set(c.handle, d.handle);
  }

  // Pages.
  const [srcPages, dstPages] = await Promise.all([
    from.call("GET", "/pages"),
    to.call("GET", "/pages"),
  ]);
  const dstPageByHandle = byKey(dstPages, "handle");
  for (const p of srcPages) {
    const body = {
      title: p.title,
      handle: p.handle,
      body_html: p.body_html,
      seo_title: p.seo_title,
      seo_description: p.seo_description,
      published: p.published,
    };
    const existing = dstPageByHandle.get(p.handle);
    say(`Page: ${p.title} (${existing ? "update" : "new"})`);
    if (DRY_RUN) continue;
    const saved = existing
      ? await to.call("PUT", `/pages/${existing.id}`, body)
      : await to.call("POST", "/pages", body);
    idMap.set(p.id, saved.id);
  }

  // Blogs and their posts.
  const [srcBlogs, dstBlogs] = await Promise.all([
    from.call("GET", "/blogs"),
    to.call("GET", "/blogs"),
  ]);
  const dstBlogByHandle = byKey(dstBlogs, "handle");
  for (const b of srcBlogs) {
    let target = dstBlogByHandle.get(b.handle);
    say(`Blog: ${b.title} (${target ? "update" : "new"})`);
    if (DRY_RUN) continue;
    target = target
      ? await to.call("PUT", `/blogs/${target.id}`, { title: b.title, handle: b.handle })
      : await to.call("POST", "/blogs", { title: b.title, handle: b.handle });
    idMap.set(b.id, target.id);
    const [srcPosts, dstPosts] = await Promise.all([
      from.all(`/articles?blog_id=${b.id}`),
      to.all(`/articles?blog_id=${target.id}`),
    ]);
    const dstPostByHandle = byKey(dstPosts, "handle");
    for (const summary of srcPosts) {
      const a = await from.call("GET", `/articles/${summary.id}`);
      const body = {
        blog_id: target.id,
        title: a.title,
        handle: a.handle,
        body_html: a.body_html,
        excerpt: a.excerpt ?? "",
        image_id: a.image ? await copyMedia(a.image.media_asset_id, a.image) : null,
        author: a.author,
        tags: a.tags,
        published: a.published,
        published_at: a.published_at,
        seo_title: a.seo_title,
        seo_description: a.seo_description,
      };
      const existing = dstPostByHandle.get(a.handle);
      console.log(`  Post: ${a.title}`);
      if (existing) await to.call("PUT", `/articles/${existing.id}`, body);
      else await to.call("POST", "/articles", body);
    }
  }

  // Menus (links point at ids, so they come after pages and blogs).
  const [srcMenus, dstMenus] = await Promise.all([
    from.call("GET", "/menus"),
    to.call("GET", "/menus"),
  ]);
  const dstMenuByHandle = byKey(dstMenus, "handle");
  const dropped = [];
  const items = (list) =>
    list.flatMap((i) => {
      const link = { type: i.link.type };
      if (i.link.url) link.url = i.link.url;
      if (i.link.id) {
        const id = idMap.get(i.link.id);
        if (!id) {
          dropped.push(i.title);
          return [];
        }
        link.id = id;
      }
      return [{ id: i.id, title: i.title, link, children: items(i.children ?? []) }];
    });
  for (const m of srcMenus) {
    const body = { title: m.title, handle: m.handle, items: items(m.items) };
    const existing = dstMenuByHandle.get(m.handle);
    say(`Menu: ${m.title} — ${body.items.length} item(s) (${existing ? "update" : "new"})`);
    if (DRY_RUN) continue;
    if (existing) await to.call("PUT", `/menus/${existing.id}`, body);
    else await to.call("POST", "/menus", body);
  }
  if (dropped.length)
    console.log(`  Skipped links to things that aren't in the new store: ${dropped.join(", ")}`);

  // The live theme: same preset, then its saved content with pictures re-uploaded.
  const themes = await from.call("GET", "/themes");
  const live = themes.find((t) => t.role === "live");
  if (!live) return console.log("\nNo live theme to copy.");
  const theme = await from.call("GET", `/themes/${live.id}`);
  const pictures = Object.entries(theme.images ?? {});
  say(`Theme: ${theme.name} (${theme.preset}) with ${pictures.length} picture(s)`);
  if (DRY_RUN) return console.log("\nDone (dry run).");
  for (const [id, image] of pictures) await copyMedia(id, image);
  const data = remap(remap(theme.data, mediaMap), handleMap);
  const created = await to.call("POST", "/themes", {
    preset: theme.preset,
    name: `${theme.name} (copied)`.slice(0, 80),
  });
  const saved = await to.call("PUT", `/themes/${created.id}/data`, { data });
  if (Object.keys(saved?.contrast ?? {}).length)
    console.log("  Note: some colors are low-contrast; the editor shows which.");
  if (PUBLISH) {
    await to.call("POST", `/themes/${created.id}/publish`, {});
    console.log("  Published: it's now the store's live theme.");
  } else console.log("  Saved unpublished: publish it from Online store → Themes.");

  console.log(`\nDone. Pictures copied: ${mediaMap.size}.`);
}

main().catch((err) => fail(err.message));
