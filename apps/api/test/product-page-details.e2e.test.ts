import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SEED_STORES } from "@cartforge/database/seed";
import { api, createTestApp, login, RUN, type Session } from "./app";

const MAIN = SEED_STORES.main.id;

describe("product page details set per product", () => {
  let app: INestApplication;
  let owner: ReturnType<typeof api>;
  let session: Session;

  const pub = (path: string) =>
    request(app.getHttpServer()).get(`/api/v1/storefront${path}`).set("X-Store-Id", MAIN);

  beforeAll(async () => {
    app = await createTestApp();
    session = await login(app, "owner@cartforge.test");
    owner = api(app, session, MAIN);
  });
  afterAll(async () => {
    await app.close();
  });

  it("saves badge, highlights, notes and care, and shows them in the storefront", async () => {
    const p = (
      await owner
        .post("/products", {
          title: `Botanical suit ${RUN}`,
          price_minor: 270000,
          compare_at_minor: 600000,
          status: "active",
          inventory_tracking: false,
          badge: "Bestseller",
          highlights: ["Stitched", "2 pieces: shirt + trouser", "  Cotton cambric "],
          fit_note: "Relaxed fit — between sizes? Size down",
          model_note: "Model is 5′6″ and wears size S",
          care_html: "<p>Hand wash cold</p><script>alert(1)</script>",
        })
        .expect(201)
    ).body.data;
    expect(p).toMatchObject({
      badge: "Bestseller",
      highlights: ["Stitched", "2 pieces: shirt + trouser", "Cotton cambric"],
      fit_note: "Relaxed fit — between sizes? Size down",
      model_note: "Model is 5′6″ and wears size S",
    });
    expect(p.care_html).toContain("Hand wash cold");
    expect(p.care_html).not.toContain("script");

    const upd = (
      await owner
        .patch(`/products/${p.id}`, { badge: "", highlights: ["Stitched"], fit_note: null })
        .expect(200)
    ).body.data;
    expect(upd).toMatchObject({ badge: null, highlights: ["Stitched"], fit_note: null });

    const shop = (await pub(`/products/${p.handle}`).expect(200)).body.data;
    expect(shop).toMatchObject({
      badge: null,
      highlights: ["Stitched"],
      model_note: "Model is 5′6″ and wears size S",
    });
    expect(shop.care_html).toContain("Hand wash cold");

    await owner
      .patch(`/products/${p.id}`, { highlights: Array.from({ length: 7 }, (_, i) => `h${i}`) })
      .expect(422);

    // Too few orders: no "N people ordered this".
    const x = (await pub(`/products/${p.id}/extras`).expect(200)).body.data;
    expect(x.order_count).toBeNull();
  });

  it("stores colour swatches and thumbnail labels", async () => {
    const png = await sharp({
      create: {
        width: 20,
        height: 20,
        channels: 3,
        background: { r: 9, g: Date.now() % 256, b: 3 },
      },
    })
      .png()
      .toBuffer();
    const img = (
      await request(app.getHttpServer())
        .post("/api/v1/media")
        .set("Cookie", session.cookies)
        .set("X-Store-Id", MAIN)
        .set("X-CSRF-Token", session.csrf)
        .attach("file", png, `neck-${RUN}.png`)
        .expect(201)
    ).body.data;
    const p = (
      await owner
        .post("/products", {
          title: `Swatch suit ${RUN}`,
          price_minor: 4799,
          media: [
            { media_asset_id: img.id, alt_text: "Close-up of the neckline", label: "Neckline" },
          ],
        })
        .expect(201)
    ).body.data;
    expect(p.media[0]).toMatchObject({ label: "Neckline", alt_text: "Close-up of the neckline" });
    await owner
      .put(`/products/${p.id}/options`, {
        options: [
          { name: "Colour", values: ["Ivory", "Rose"], swatches: { Ivory: "#EFE6D6" } },
          { name: "Size", values: ["S", "M"] },
        ],
      })
      .expect(200);
    await owner
      .put(`/products/${p.id}/options`, {
        options: [{ name: "Colour", values: ["Ivory"], swatches: { Ivory: "ivory" } }],
      })
      .expect(422);

    const detail = (await owner.get(`/products/${p.id}`).expect(200)).body.data;
    const colour = detail.options.find((o: { name: string }) => o.name === "Colour");
    expect(colour.values.map((v: { swatch: string | null }) => v.swatch)).toEqual([
      "#efe6d6",
      null,
    ]);
    await owner
      .patch(`/products/${p.id}/variants`, {
        variant_ids: detail.variants.map((v: { id: string }) => v.id),
        set: { price_minor: 4799 },
      })
      .expect(200);
    await owner.post(`/products/${p.id}/publish`).expect(200);

    const shop = (await pub(`/products/${p.handle}`).expect(200)).body.data;
    expect(shop.options[0]).toEqual({
      name: "Colour",
      values: ["Ivory", "Rose"],
      swatches: { Ivory: "#efe6d6" },
    });
    expect(shop.options[1]).toEqual({ name: "Size", values: ["S", "M"] });
    expect(shop.images[0]).toMatchObject({ label: "Neckline", alt: "Close-up of the neckline" });
  });
});
