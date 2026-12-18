import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

/** Product labels: the default list, picking two on a product, collection rules, automatic labels. */
describe("product labels", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  let abaya = { id: "", handle: "" };
  let kaftan = { id: "", handle: "" };
  let ramadan = "";
  type L = { id: string; key: string; name: string; kind: string; enabled: boolean };
  let labels: L[] = [];
  const byKey = (k: string) => labels.find((l) => l.key === k)!;

  const shop = (path: string) =>
    request(app.getHttpServer()).get(`/api/v1/storefront${path}`).set("X-Store-Id", storeId);
  const shown = async (handle: string) =>
    ((await shop(`/products/${handle}`).expect(200)).body.data.labels as { key: string }[]).map(
      (l) => l.key,
    );
  const mk = async (title: string) => {
    const p = (
      await owner
        .post("/products", {
          title: `${title} ${RUN}`,
          price_minor: 50000,
          status: "active",
          inventory_quantity: 40,
        })
        .expect(201)
    ).body.data;
    return { id: p.id as string, handle: p.handle as string };
  };

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    process.env.CARTFORGE_EDITION = "saas";
    app = await createTestApp();
    const merchant = await login(app, "other@cartforge.test");
    storeId = (
      await request(app.getHttpServer())
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Label Store ${RUN}`, currency: "AED" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
    abaya = await mk("Black Abaya");
    kaftan = await mk("Linen Kaftan");
    ramadan = (
      await owner.post("/collections", { title: `Ramadan ${RUN}`, status: "active" }).expect(201)
    ).body.data.id;
    await prisma.collectionProduct.create({
      data: { collection_id: ramadan, product_id: kaftan.id, store_id: storeId, position: 0 },
    });
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await app.close();
  });

  it("gives a new store the default list, automatic labels switched off", async () => {
    labels = (await owner.get("/labels").expect(200)).body.data;
    expect(labels.map((l) => l.key)).toEqual([
      "new",
      "exclusive",
      "most_desired",
      "limited_edition",
      "gift_with_purchase",
      "back_in_stock",
      "new_to_sale",
      "further_reduction",
      "low_stock",
    ]);
    expect(labels.filter((l) => l.kind === "auto").every((l) => !l.enabled)).toBe(true);
    expect(byKey("new")).toMatchObject({ days: 30 });
    expect(await shown(abaya.handle)).toEqual([]);
  });

  it("shows up to two labels picked on a product, in order", async () => {
    await owner
      .put(`/labels/products/${abaya.id}`, {
        label_ids: [byKey("exclusive").id, byKey("most_desired").id, byKey("new").id],
      })
      .expect(422);
    const set = await owner
      .put(`/labels/products/${abaya.id}`, {
        label_ids: [byKey("most_desired").id, byKey("exclusive").id],
      })
      .expect(200);
    expect(set.body.data.showing.map((l: { text: string }) => l.text)).toEqual([
      "Most desired",
      "Exclusive",
    ]);
    const list = (await shop(`/products?q=${encodeURIComponent(RUN)}`).expect(200)).body.data;
    const card = list.find((p: { id: string }) => p.id === abaya.id);
    expect(card.labels).toEqual([
      { key: "most_desired", text: "Most desired", style: "neutral" },
      { key: "exclusive", text: "Exclusive", style: "neutral" },
    ]);
  });

  it("shows a label on every product in a collection, and automatic ones when switched on", async () => {
    const le = byKey("limited_edition");
    await owner
      .put(`/labels/${le.id}`, { name: "Ramadan edit", style: "tint", collection_ids: [ramadan] })
      .expect(200);
    expect(await shown(kaftan.handle)).toEqual(["limited_edition"]);

    const n = byKey("new");
    await owner.put(`/labels/${n.id}`, { name: "New", enabled: true, days: 30 }).expect(200);
    // "New" ranks first in the list, so it comes before the collection rule.
    expect(await shown(kaftan.handle)).toEqual(["new", "limited_edition"]);
    // The product's own two labels still win.
    expect(await shown(abaya.handle)).toEqual(["most_desired", "exclusive"]);

    await owner
      .put(`/labels/products/${kaftan.id}`, { label_ids: [], hide_auto_labels: true })
      .expect(200);
    expect(await shown(kaftan.handle)).toEqual([]);
    await owner
      .put(`/labels/products/${kaftan.id}`, { label_ids: [], hide_auto_labels: false })
      .expect(200);

    // Published long ago: no longer new.
    await prisma.product.update({
      where: { id: kaftan.id },
      data: { published_at: new Date(Date.now() - 60 * 864e5) },
    });
    expect(await shown(kaftan.handle)).toEqual(["limited_edition"]);
  });

  it("marks products that just joined a sale", async () => {
    const nts = byKey("new_to_sale");
    await owner.put(`/labels/${nts.id}`, { name: "New to sale", enabled: true }).expect(200);
    await owner
      .post("/sales", {
        title: "Eid",
        value: 2000,
        target: { all: false, product_ids: [kaftan.id], collection_ids: [] },
      })
      .expect(201);
    expect(await shown(kaftan.handle)).toContain("new_to_sale");
  });

  it("adds and removes a label in bulk, and keeps automatic labels from being deleted", async () => {
    const gift = byKey("gift_with_purchase");
    const add = await owner
      .post("/labels/bulk", {
        label_id: gift.id,
        action: "add",
        product_ids: [abaya.id, kaftan.id],
      })
      .expect(200);
    expect(add.body.data).toEqual({ updated: 1, skipped: 1 }); // the abaya already has two
    expect(await shown(kaftan.handle)).toContain("gift_with_purchase");
    await owner
      .post("/labels/bulk", { label_id: gift.id, action: "remove", product_ids: [kaftan.id] })
      .expect(200);
    expect(await shown(kaftan.handle)).not.toContain("gift_with_purchase");

    await owner.delete(`/labels/${byKey("new").id}`).expect(422);
    const custom = (await owner.post("/labels", { name: "Eid exclusive" }).expect(201)).body.data;
    expect(custom).toMatchObject({ key: "eid_exclusive", kind: "manual", position: 9 });
    await owner.delete(`/labels/${custom.id}`).expect(200);
  });

  it("keeps custom colours, and lets a collection choose its labels", async () => {
    const bad = await owner.post("/labels", { name: "Eid edit", style: "custom" }).expect(422);
    expect(bad.body.error.fields.map((f: { path: string }) => f.path)).toEqual([
      "bg_color",
      "text_color",
    ]);
    const eid = (
      await owner
        .post("/labels", {
          name: "Eid edit",
          style: "custom",
          bg_color: "#1F3A2E",
          text_color: "#F5E9D3",
          collection_ids: [ramadan],
        })
        .expect(201)
    ).body.data;
    expect(eid).toMatchObject({ style: "custom", bg_color: "#1f3a2e", text_color: "#f5e9d3" });
    expect(
      (await owner.get(`/labels/collections/${ramadan}`).expect(200)).body.data.label_ids,
    ).toContain(eid.id);
    // Ranked first, so it shows ahead of the kaftan's other labels.
    const ids = (await owner.get("/labels").expect(200)).body.data.map((l: { id: string }) => l.id);
    await owner
      .put("/labels/order", { ids: [eid.id, ...ids.filter((i: string) => i !== eid.id)] })
      .expect(200);
    const card = (await shop(`/products/${kaftan.handle}`).expect(200)).body.data.labels;
    expect(card).toContainEqual({
      key: "eid_edit",
      text: "Eid edit",
      style: "custom",
      bg: "#1f3a2e",
      fg: "#f5e9d3",
    });

    // The collection page replaces its list: only Exclusive now.
    const set = await owner
      .put(`/labels/collections/${ramadan}`, { label_ids: [byKey("exclusive").id] })
      .expect(200);
    expect(set.body.data.label_ids).toEqual([byKey("exclusive").id]);
    const after = (await owner.get("/labels").expect(200)).body.data as {
      id: string;
      collection_ids: string[];
    }[];
    expect(after.find((l) => l.id === eid.id)!.collection_ids).toEqual([]);
    expect(await shown(kaftan.handle)).toContain("exclusive");
    expect(await shown(kaftan.handle)).not.toContain("eid_edit");

    // Switching to a theme style drops the colours.
    const plain = (
      await owner
        .put(`/labels/${eid.id}`, {
          name: "Eid edit",
          style: "dark",
          bg_color: "#000000",
          text_color: "#ffffff",
        })
        .expect(200)
    ).body.data;
    expect(plain).toMatchObject({ style: "dark", bg_color: null, text_color: null });
  });
});
