import { randomBytes } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { StockAlertsService } from "../src/inventory/stock-alerts.service";
import { Mailer } from "../src/mail/mailer";
import { WishlistEmailsService, WishlistService } from "@shopsyard-app/wishlist/api";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

/** Wishlist and Back in stock, step 1 (docs/APPS.md §8): data, admin and storefront API. */
describe("wishlist app", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let preview: string | undefined;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let ip = 0;
  let dress: { id: string; variants: { id: string; title: string }[] };
  let coat: { id: string; variants: { id: string; title: string }[] };
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const http = () => request(app.getHttpServer());
  const guestKey = `guest_${RUN}_${"k".repeat(24)}`.slice(0, 48);
  const otherKey = `other_${RUN}_${"q".repeat(24)}`.slice(0, 48);
  const shop = (method: "get" | "post" | "delete", path: string, key: string | null = guestKey) => {
    const agent = http();
    const r = agent[method](`/api/v1/storefront/wishlist${path}`)
      .set("X-Store-Id", storeId)
      .set("X-Shopper-Ip", `198.51.100.${(ip += 1) % 250}`);
    return key ? r.set("X-Wishlist-Key", key) : r;
  };
  const size = (p: typeof dress, s: string) => p.variants.find((v) => v.title.endsWith(s))!;

  async function product(title: string, stock: Record<string, number>, price = 5000) {
    const p = (
      await owner.post("/products", { title, status: "active", price_minor: price }).expect(201)
    ).body.data;
    await owner
      .put(`/products/${p.id}/options`, {
        options: [{ name: "Size", values: Object.keys(stock) }],
        confirm_removals: true,
      })
      .expect(200);
    const detail = (await owner.get(`/products/${p.id}`).expect(200)).body.data;
    await owner
      .patch(`/products/${p.id}/variants`, {
        variant_ids: detail.variants.map((v: { id: string }) => v.id),
        set: { price_minor: price, inventory_tracking: true },
      })
      .expect(200);
    for (const v of detail.variants as { id: string; title: string }[]) {
      const qty = stock[v.title] ?? 0;
      if (qty)
        await owner
          .post("/inventory/adjustments", {
            variant_id: v.id,
            mode: "set",
            quantity: qty,
            reason: "received",
          })
          .expect(201);
    }
    return { id: p.id as string, variants: detail.variants as { id: string; title: string }[] };
  }

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    preview = process.env.CARTFORGE_PREVIEW_APPS;
    process.env.CARTFORGE_EDITION = "saas";
    // Released: in every store's App Store without the preview list.
    delete process.env.CARTFORGE_PREVIEW_APPS;
    app = await createTestApp();
    const merchant = await login(app, "other@cartforge.test");
    storeId = (
      await http()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Wishlist shop ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    await prisma.store.update({ where: { id: storeId }, data: { status: "active" } });
    owner = api(app, merchant, storeId);
    dress = await product(`Black linen dress ${RUN}`, { S: 4, M: 0, L: 2 }, 8000);
    coat = await product(`Wool overcoat ${RUN}`, { S: 2, M: 1 }, 20000);
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    if (preview === undefined) delete process.env.CARTFORGE_PREVIEW_APPS;
    else process.env.CARTFORGE_PREVIEW_APPS = preview;
    await prisma.$disconnect();
    await app.close();
  });

  it("is in the App Store for every store", async () => {
    const list = (await owner.get("/apps").expect(200)).body.data as { key: string }[];
    expect(list.map((a) => a.key)).toContain("wishlist");
  });

  it("does nothing until the app is installed", async () => {
    await shop("get", "/config").expect(404);
    await shop("post", "/items").send({ product_id: dress.id }).expect(404);
    await owner.get("/wishlist/dashboard").expect(404);
    await owner.post("/apps/wishlist/install").expect(201);
    const cfg = (await shop("get", "/config").expect(200)).body.data;
    expect(cfg).toMatchObject({
      enabled: true,
      card_heart: true,
      one_tap_notify: true,
      guests: true,
      show_count: false,
    });
    expect(cfg.consent_text).toContain(`Wishlist shop ${RUN}`);
  });

  it("lets a guest save, see and remove products, keyed by their browser", async () => {
    await shop("get", "", null).expect(422);
    await shop("get", "", "short").expect(422);
    const empty = await shop("get", "").expect(200);
    expect(empty.headers["cache-control"]).toBe("no-store");
    expect(empty.body.data).toMatchObject({ items: [], product_ids: [], signed_in: false });

    await shop("post", "/items")
      .send({ product_id: dress.id, variant_id: size(dress, "S").id })
      .expect(200);
    await shop("post", "/items").send({ product_id: dress.id }).expect(200); // again: no change
    const list = (await shop("post", "/items").send({ product_id: coat.id }).expect(200)).body.data;
    expect(list.product_ids).toEqual([coat.id, dress.id]);
    const item = list.items.find((i: { product_id: string }) => i.product_id === dress.id);
    expect(item).toMatchObject({ saved_price_minor: 8000, available: true, label: null });
    // The key is stored hashed, never as sent.
    const row = await prisma.wishlist.findFirst({
      where: { store_id: storeId, customer_id: null },
    });
    expect(row?.guest_key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.guest_key_hash).not.toContain(guestKey);

    // Someone else's browser sees their own (empty) list.
    expect((await shop("get", "", otherKey).expect(200)).body.data.items).toEqual([]);

    const removed = (await shop("delete", `/items/${coat.id}`).expect(200)).body.data;
    expect(removed.product_ids).toEqual([dress.id]);
    await shop("post", "/items")
      .send({ product_id: "00000000-0000-4000-8000-00000000ffff" })
      .expect(404);
  });

  it("labels a price drop against the price when saved", async () => {
    const detail = (await owner.get(`/products/${dress.id}`).expect(200)).body.data;
    await owner
      .patch(`/products/${dress.id}/variants`, {
        variant_ids: detail.variants.map((v: { id: string }) => v.id),
        set: { price_minor: 6000 },
      })
      .expect(200);
    const item = (await shop("get", "").expect(200)).body.data.items[0];
    expect(item).toMatchObject({
      price_minor: 6000,
      saved_price_minor: 8000,
      label: "price_dropped",
    });
  });

  it("shares a read-only list that never says whose it is", async () => {
    const token = (await shop("post", "/share").expect(200)).body.data.share_token;
    expect(token).toMatch(/^[A-Za-z0-9_-]{16,32}$/);
    expect((await shop("post", "/share").expect(200)).body.data.share_token).toBe(token);
    const shared = await shop("get", `/shared/${token}`, null).expect(200);
    expect(shared.body.data.items.map((i: { product_id: string }) => i.product_id)).toEqual([
      dress.id,
    ]);
    const text = JSON.stringify(shared.body);
    for (const leak of ["email", "customer", "guest", "wishlist_id", "share_token"])
      expect(text).not.toContain(leak);
    await shop("get", "/shared/nope-not-a-real-token", null).expect(404);
    await owner.patch("/apps/wishlist/settings", { share: false }).expect(200);
    await shop("get", `/shared/${token}`, null).expect(404);
    await owner.patch("/apps/wishlist/settings", { share: true }).expect(200);
  });

  let customerToken = "";
  const zara = `zara-${RUN}@example.com`;

  it("one-tap Notify me for a signed-in shopper uses their account email", async () => {
    customerToken = (
      await http()
        .post("/api/v1/storefront/account/register")
        .set("X-Store-Id", storeId)
        .send({ email: zara, password: "Correct-horse-9", first_name: "Zara", last_name: "Ali" })
        .expect(200)
    ).body.data.token;
    const res = await shop("post", "/notify", null)
      .set("X-Customer-Token", customerToken)
      .send({ variant_id: size(dress, "M").id, add_to_wishlist: true })
      .expect(200);
    expect(res.body.data).toEqual({ email_hint: "z•••@example.com", added_to_wishlist: true });
    const alert = await prisma.stockAlert.findFirst({ where: { store_id: storeId, email: zara } });
    expect(alert?.customer_id).not.toBeNull();
    const mine = (await shop("get", "", null).set("X-Customer-Token", customerToken).expect(200))
      .body.data;
    expect(mine).toMatchObject({ signed_in: true, product_ids: [dress.id] });
    // Saved after the price fell, so no "price dropped" for this shopper.
    expect(mine.items[0]).toMatchObject({
      saved_price_minor: 6000,
      label: "sold_out",
      available: false,
      variant_title: "M",
    });
  });

  it("a guest types their email once; bots get nothing saved", async () => {
    await shop("post", "/notify", otherKey)
      .send({ variant_id: size(dress, "M").id })
      .expect(422);
    const res = await shop("post", "/notify", otherKey)
      .send({
        variant_id: size(dress, "M").id,
        email: `Guest-${RUN}@Example.com`,
        add_to_wishlist: true,
        marketing: true,
      })
      .expect(200);
    expect(res.body.data.added_to_wishlist).toBe(true);
    const guest = await prisma.customer.findFirst({
      where: { store_id: storeId, email: `guest-${RUN}@example.com` },
    });
    expect(guest?.accepts_marketing).toBe(true);
    await shop("post", "/notify", otherKey)
      .send({ variant_id: size(dress, "M").id, email: `bot-${RUN}@example.com`, website: "x" })
      .expect(200);
    expect(
      await prisma.stockAlert.count({
        where: { store_id: storeId, email: `bot-${RUN}@example.com` },
      }),
    ).toBe(0);
  });

  it("joins the guest list to the account on sign-in", async () => {
    await shop("post", "/items", otherKey).send({ product_id: coat.id }).expect(200);
    await shop("post", "/merge", otherKey).expect(401);
    const merged = (
      await shop("post", "/merge", otherKey).set("X-Customer-Token", customerToken).expect(200)
    ).body.data;
    expect(merged.product_ids.sort()).toEqual([coat.id, dress.id].sort());
    expect((await shop("get", "", otherKey).expect(200)).body.data.items).toEqual([]);
  });

  it("Most wanted ranks by saves and waiting, and won't email while sold out", async () => {
    const wanted = (await owner.get("/wishlist/most-wanted").expect(200)).body.data;
    expect(wanted[0]).toMatchObject({
      product_id: dress.id,
      saves: 2,
      waiting: 2,
      stock: "sold_out",
      sold_out_variants: ["M"],
      variant_title: "M",
    });
    expect((await owner.get("/wishlist/most-wanted?filter=low").expect(200)).body.data).toEqual([
      expect.objectContaining({ product_id: coat.id, stock: "low", available: 3 }),
    ]);
    expect(
      (await owner.get(`/wishlist/most-wanted?q=${encodeURIComponent("overcoat")}`).expect(200))
        .body.data,
    ).toHaveLength(1);
    await owner.post(`/wishlist/most-wanted/${dress.id}/notify`).expect(409);
  });

  it("lists requests for the admin and exports them as CSV", async () => {
    const res = (await owner.get("/wishlist/requests").expect(200)).body;
    expect(res).toMatchObject({ total: 2, waiting: 2, sent: 0 });
    const signedIn = res.data.find((r: { email: string }) => r.email === zara);
    expect(signedIn).toMatchObject({
      signed_in: true,
      variant_title: "M",
      notified_at: null,
      ordered: false,
    });
    const csv = await owner.get("/wishlist/requests.csv").expect(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text.split("\n")[0]).toBe(
      "Email,Signed in,Product,Size,Asked,Emailed,Clicked,Ordered",
    );
    expect(csv.text).toContain(`${zara},Yes,Black linen dress ${RUN},M,`);
  });

  it("emails waiting shoppers once the size is back, and logs it for the dashboard", async () => {
    await owner
      .post("/inventory/adjustments", {
        variant_id: size(dress, "M").id,
        mode: "set",
        quantity: 5,
        reason: "received",
      })
      .expect(201);
    // The automatic sweep may beat us to it; either way everyone is emailed once.
    let sent = 0;
    const now = await owner.post(`/wishlist/most-wanted/${dress.id}/notify`);
    if (now.status === 200) sent = now.body.data.sent;
    else expect(now.status).toBe(409);
    const logged = () =>
      prisma.wishlistEmail.count({ where: { store_id: storeId, kind: "back_in_stock" } });
    for (let i = 0; i < 30; i++) {
      if ((await logged()) === 2) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(sent).toBeLessThanOrEqual(2);
    expect(await prisma.stockAlert.count({ where: { store_id: storeId, notified_at: null } })).toBe(
      0,
    );
    expect(
      await prisma.wishlistEmail.count({ where: { store_id: storeId, kind: "back_in_stock" } }),
    ).toBe(2);
    const mine = (await shop("get", "", null).set("X-Customer-Token", customerToken).expect(200))
      .body.data;
    expect(mine.items.find((i: { product_id: string }) => i.product_id === dress.id).label).toBe(
      "back_in_stock",
    );
  });

  it("dashboard: metrics, usage against the plan, most wanted and checklist", async () => {
    const d = (await owner.get("/wishlist/dashboard").expect(200)).body.data;
    expect(d.metrics.saves.value).toBe(3);
    expect(d.metrics.requests.value).toBe(2);
    expect(d.metrics.emails_sent.value).toBe(2);
    expect(d.metrics.saves.previous).toBeNull(); // nothing before this period
    expect(d.metrics.saves.daily).toHaveLength(30);
    expect(d.week).toHaveLength(7);
    expect(d.week[6]).toBe(3);
    // Back-in-stock emails don't count against the allowance.
    expect(d.usage).toMatchObject({ used: 0, allowance: expect.any(Number) });
    expect(d.most_wanted[0].product_id).toBe(dress.id);
    expect(d.setup.steps.map((s: { key: string; state: string }) => [s.key, s.state])).toEqual([
      ["heart", "done"],
      ["look", "todo"],
      ["emails", "todo"],
      ["test_email", "todo"],
    ]);
  });

  it("guests can be switched off: then only signed-in shoppers save", async () => {
    await owner.patch("/apps/wishlist/settings", { guests: false }).expect(200);
    await shop("post", "/items").send({ product_id: coat.id }).expect(401);
    await shop("post", "/items", null)
      .set("X-Customer-Token", customerToken)
      .send({ product_id: coat.id })
      .expect(200);
    await owner.patch("/apps/wishlist/settings", { guests: true }).expect(200);
  });

  // ── Step 3: the app's own emails ──

  const DAY = 86_400_000;
  /** A signed-up shopper with saved items, made straight in the database. */
  async function saver(
    name: string,
    accepts: boolean,
    items: { product: string; saved: number; daysAgo?: number; variant?: string }[],
  ) {
    const email = `${name}-${RUN}@example.com`;
    const c = await prisma.customer.create({
      data: { store_id: storeId, email, first_name: name, accepts_marketing: accepts },
    });
    const w = await prisma.wishlist.create({ data: { store_id: storeId, customer_id: c.id } });
    for (const i of items)
      await prisma.wishlistItem.create({
        data: {
          store_id: storeId,
          wishlist_id: w.id,
          product_id: i.product,
          variant_id: i.variant ?? null,
          saved_price_minor: BigInt(i.saved),
          created_at: new Date(Date.now() - (i.daysAgo ?? 0) * DAY),
        },
      });
    return email;
  }
  const mails = () => vi.mocked(app.get(Mailer).send).mock.calls.map((c) => c[0]);
  const run = (at = new Date()) => app.get(WishlistEmailsService).run(at, storeId);
  let amy = "";

  it("price drop: one email to a shopper who said yes, in the store's branding, once", async () => {
    vi.spyOn(app.get(Mailer), "send");
    amy = await saver("amy", true, [{ product: dress.id, saved: 8000 }]);
    const ben = await saver("ben", false, [{ product: dress.id, saved: 8000 }]);
    const r = await run();
    expect(r).toMatchObject({ price_drop: 1, low_stock: 0, reminder: 0, waiting: 0 });
    const sent = mails().filter((m) => m.to === amy);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ fromName: `Wishlist shop ${RUN}`, storeId });
    expect(sent[0]!.subject).toContain(`Black linen dress ${RUN}`);
    expect(sent[0]!.text).toContain("Was ");
    // The store's name and colours lead; only the shared footer line names the platform.
    expect(sent[0]!.html).toContain(`>Wishlist shop ${RUN}</div>`);
    expect(sent[0]!.html.match(/ShopsYard/g) ?? []).toHaveLength(1);
    expect(sent[0]!.html).toMatch(/\/wishlist\/unsubscribe\/[a-f0-9]{32}/);
    expect(sent[0]!.headers?.["List-Unsubscribe"]).toMatch(/\/wishlist\/unsubscribe\//);
    // Never anyone else's address in it.
    expect(sent[0]!.html).not.toContain(ben);
    expect(mails().some((m) => m.to === ben)).toBe(false);
    const row = await prisma.wishlistEmail.findFirst({ where: { store_id: storeId, email: amy } });
    expect(row).toMatchObject({ kind: "price_drop", product_id: dress.id });
    // Again: nothing new.
    expect((await run()).price_drop).toBe(0);
  });

  it("one email a day: the reminder waits until tomorrow, and skips what was bought", async () => {
    await owner
      .patch("/apps/wishlist/settings", { reminder_email: true, reminder_days: 7 })
      .expect(200);
    const w = await prisma.wishlist.findFirst({
      where: { store_id: storeId, customer: { email: amy } },
    });
    await prisma.wishlistItem.create({
      data: {
        store_id: storeId,
        wishlist_id: w!.id,
        product_id: coat.id,
        saved_price_minor: 20000n,
        created_at: new Date(Date.now() - 10 * DAY),
      },
    });
    expect((await run()).reminder).toBe(0); // amy had one today
    const tomorrow = new Date(Date.now() + 25 * 3_600_000);
    expect((await run(tomorrow)).reminder).toBe(1);
    const last = mails()
      .filter((m) => m.to === amy)
      .at(-1)!;
    expect(last.subject).toContain("Still thinking it over");
    await owner.patch("/apps/wishlist/settings", { reminder_email: false }).expect(200);
  });

  it("low stock: emails savers when only a few are left", async () => {
    await owner
      .patch("/apps/wishlist/settings", { low_stock_email: true, low_stock_at: 3 })
      .expect(200);
    const dan = await saver("dan", true, [{ product: coat.id, saved: 20000 }]);
    const r = await run();
    expect(r.low_stock).toBe(1);
    const mail = mails().find((m) => m.to === dan)!;
    expect(mail.subject).toContain("Only a few left");
    expect(mail.text).toContain("Only 3 left");
    await owner.patch("/apps/wishlist/settings", { low_stock_email: false }).expect(200);
  });

  it("records opens and clicks; a click opens the product", async () => {
    const row = await prisma.wishlistEmail.findFirst({
      where: { store_id: storeId, email: amy, kind: "price_drop" },
    });
    const event = (token: string, kind: string) =>
      http()
        .post("/api/v1/storefront/wishlist/email-events")
        .set("X-Store-Id", storeId)
        .send({ token, kind });
    await event(row!.token, "open").expect(200);
    const click = await event(row!.token, "click").expect(200);
    const handle = (await owner.get(`/products/${dress.id}`).expect(200)).body.data.handle;
    expect(click.body.data).toEqual({ path: `/products/${handle}` });
    const after = await prisma.wishlistEmail.findUnique({ where: { id: row!.id } });
    expect(after?.opened_at).not.toBeNull();
    expect(after?.clicked_at).not.toBeNull();
    await event("0".repeat(32), "click").expect(404);
    await event("not-a-token", "click").expect(422);
  });

  it("unsubscribe: asks first, then no more wishlist emails to that address", async () => {
    const row = await prisma.wishlistEmail.findFirst({ where: { store_id: storeId, email: amy } });
    const path = `/api/v1/storefront/wishlist/unsubscribe/${row!.token}`;
    const get = () => http().get(path).set("X-Store-Id", storeId);
    expect((await get().expect(200)).body.data).toEqual({ unsubscribed: false });
    await http().post(path).set("X-Store-Id", storeId).expect(204);
    expect((await get().expect(200)).body.data).toEqual({ unsubscribed: true });
    await http()
      .get(`/api/v1/storefront/wishlist/unsubscribe/${"f".repeat(32)}`)
      .set("X-Store-Id", storeId)
      .expect(404);
    // A new price drop for amy: nothing goes out.
    await prisma.wishlistItem.updateMany({
      where: { store_id: storeId, wishlist: { customer: { email: amy } } },
      data: { price_emailed_at: null, saved_price_minor: 30000n },
    });
    const before = mails().filter((m) => m.to === amy).length;
    await run(new Date(Date.now() + 50 * 3_600_000));
    expect(mails().filter((m) => m.to === amy)).toHaveLength(before);
  });

  it("never goes over the monthly allowance: what's due waits", async () => {
    const usage = (await owner.get("/wishlist/dashboard").expect(200)).body.data.usage;
    const fill = usage.allowance - usage.used;
    await prisma.wishlistEmail.createMany({
      data: Array.from({ length: fill }, (_, i) => ({
        store_id: storeId,
        kind: "price_drop",
        email: `filler-${i}-${RUN}@example.com`,
        token: randomBytes(16).toString("hex"),
      })),
    });
    const fay = await saver("fay", true, [{ product: dress.id, saved: 8000 }]);
    const held = await run();
    expect(held).toMatchObject({ price_drop: 0, waiting: 1 });
    expect(mails().some((m) => m.to === fay)).toBe(false);
    const item = await prisma.wishlistItem.findFirst({
      where: { store_id: storeId, wishlist: { customer: { email: fay } } },
    });
    expect(item?.price_emailed_at).toBeNull();
    await prisma.wishlistEmail.deleteMany({
      where: { store_id: storeId, email: { startsWith: "filler-" } },
    });
    expect((await run()).price_drop).toBe(1);
    expect(mails().some((m) => m.to === fay)).toBe(true);
  });

  it("back in stock: short stock goes out in batches, first asked first", async () => {
    await owner.patch("/apps/wishlist/settings", { batch_per_unit: 1 }).expect(200);
    const hat = await product(`Straw hat ${RUN}`, { S: 0 });
    const v = size(hat, "S").id;
    for (const n of [1, 2, 3])
      await prisma.stockAlert.create({
        data: {
          store_id: storeId,
          variant_id: v,
          email: `hat${n}-${RUN}@example.com`,
          created_at: new Date(Date.now() - (10 - n) * 60_000),
        },
      });
    await owner
      .post("/inventory/adjustments", {
        variant_id: v,
        mode: "set",
        quantity: 1,
        reason: "received",
      })
      .expect(201);
    const alerts = app.get(StockAlertsService);
    const notified = () =>
      prisma.stockAlert.findMany({
        where: { variant_id: v, notified_at: { not: null } },
        select: { email: true },
      });
    // The automatic sweep after the stock change usually sends the first batch.
    for (let i = 0; i < 20 && !(await notified()).length; i++)
      await new Promise((r) => setTimeout(r, 100));
    if (!(await notified()).length) await alerts.notifyVariant(storeId, v);
    expect((await notified()).map((a) => a.email)).toEqual([`hat1-${RUN}@example.com`]);
    // The next batch waits a day…
    expect(await alerts.notifyVariant(storeId, v)).toBe(0);
    // …unless the merchant sends now.
    expect(await alerts.notifyVariant(storeId, v, true)).toBe(1);
    expect(await notified()).toHaveLength(2);
    await owner.patch("/apps/wishlist/settings", { batch_per_unit: 50 }).expect(200);
  });

  // ── Step 6: the Emails tab ──

  it("previews unsaved words with sample content, escaped, in the store's look", async () => {
    const p = (
      await owner
        .post("/wishlist/emails/preview", {
          kind: "price_drop",
          subject: "{product} is {price} now at {store}",
          heading: "Cheaper <b>now</b>",
          body: "Hi {first_name}, {item} was {was}. {typo}",
        })
        .expect(200)
    ).body.data;
    expect(p.subject).toContain(` now at Wishlist shop ${RUN}`);
    expect(p.html).toContain("Cheaper &lt;b&gt;now&lt;/b&gt;");
    expect(p.html).toContain("Hi Ayesha, ");
    expect(p.html).toContain("{typo}");
    expect(p.html).toContain(`>Wishlist shop ${RUN}</div>`);
    // A sample shopper only: never a real shopper's details.
    for (const real of [amy, zara, "dan-", "fay-"]) expect(p.html).not.toContain(real);
    const back = (
      await owner.post("/wishlist/emails/preview", { kind: "back_in_stock" }).expect(200)
    ).body.data;
    expect(back.subject).toMatch(/^Back in stock: /);
    expect(back.html).toContain("It&#39;s back in stock");
    await owner.post("/wishlist/emails/preview", { kind: "nope" }).expect(422);
    await owner.post("/wishlist/emails/preview", { kind: "reminder", body: "" }).expect(422);
  });

  it("sends a test to the signed-in staff member and ticks the Getting started step", async () => {
    const mailer = app.get(Mailer);
    // Development only logs emails, so the test says so plainly.
    await owner.post("/wishlist/emails/test", { kind: "low_stock" }).expect(409);
    const enabled = vi.spyOn(mailer, "enabled", "get").mockReturnValue(true);
    vi.mocked(mailer.send).mockResolvedValueOnce(true);
    try {
      const r = (
        await owner
          .post("/wishlist/emails/test", { kind: "low_stock", subject: "Hurry: {product}" })
          .expect(200)
      ).body.data;
      expect(r.to).toBe("other@cartforge.test");
      const last = mails().at(-1)!;
      expect(last.to).toBe("other@cartforge.test");
      expect(last.subject).toMatch(/^\[Test\] Hurry: /);
    } finally {
      enabled.mockRestore();
    }
    const d = (await owner.get("/wishlist/dashboard").expect(200)).body.data;
    expect(d.setup.steps.find((s: { key: string }) => s.key === "test_email").state).toBe("done");
  });

  it("the merchant's own words reach a real price-drop email", async () => {
    await owner
      .patch("/apps/wishlist/settings", {
        emails: {
          price_drop: {
            subject: "Cheaper now: {product}",
            body: "Good news {first_name}: {item} is now {price}, was {was}.",
            button: "Grab it",
          },
        },
      })
      .expect(200);
    await owner.patch("/apps/wishlist/settings", { emails: { nope: {} } }).expect(422);
    const gia = await saver("gia", true, [{ product: dress.id, saved: 30000 }]);
    expect((await run()).price_drop).toBeGreaterThanOrEqual(1);
    const mail = mails().find((m) => m.to === gia)!;
    expect(mail.subject).toBe(`Cheaper now: Black linen dress ${RUN}`);
    expect(mail.text).toContain(`Good news gia: Black linen dress ${RUN} is now `);
    expect(mail.text).toMatch(/, was PKR\s30,000\./);
    expect(mail.html).toContain("Grab it");
    // Words not changed keep the default.
    expect(mail.html).toContain("A price dropped on your wishlist");
    await owner.patch("/apps/wishlist/settings", { emails: {} }).expect(200);
  });

  it("purges the store's wishlists after uninstall", async () => {
    const before = await prisma.wishlist.count({ where: { store_id: storeId } });
    expect(before).toBeGreaterThan(0);
    const service = app.get(WishlistService);
    await prisma.$transaction((tx) => service.purgeStore(tx, storeId));
    expect(await prisma.wishlist.count({ where: { store_id: storeId } })).toBe(0);
    expect(await prisma.wishlistItem.count({ where: { store_id: storeId } })).toBe(0);
    expect(await prisma.wishlistEmail.count({ where: { store_id: storeId } })).toBe(0);
  });
});
