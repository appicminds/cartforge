import { describe, expect, it } from "vitest";
import {
  ALL_REVIEWS_TEMPLATE,
  PRESETS,
  REVIEW_WIDGETS,
  SECTIONS,
  addReviewWidget,
  addReviewsToTheme,
  appAllows,
  hasReviewWidget,
  newSection,
  validateTheme,
} from "./index";

describe("app blocks and sections", () => {
  it("are offered only while their app is installed", () => {
    expect(appAllows(SECTIONS.product_reviews!, [])).toBe(false);
    expect(appAllows(SECTIONS.product_reviews!, ["reviews"])).toBe(true);
    expect(appAllows(SECTIONS.rich_text!, [])).toBe(true);
    const rating = SECTIONS.main_product!.blocks!.find((b) => b.type === "rating")!;
    expect(appAllows(rating, [])).toBe(false);
  });

  it("presets carry the Reviews pieces, with ids that stay the same", () => {
    for (const p of PRESETS) expect(addReviewsToTheme(p.build()), p.key).toBeNull();
    expect(JSON.stringify(PRESETS[0]!.build())).toBe(JSON.stringify(PRESETS[0]!.build()));
  });

  it("Reviews adds stars under the title and a reviews section, once, to older themes", () => {
    for (const p of PRESETS) {
      const t = p.build();
      // A theme made before the app existed.
      t.templates.product = t.templates.product
        .filter((s) => s.type !== "product_reviews")
        .map((s) => ({ ...s, blocks: s.blocks.filter((b) => b.type !== "rating") }));
      t.alternates.product = { bridal: JSON.parse(JSON.stringify(t.templates.product)) };
      const next = addReviewsToTheme(t)!;
      expect(next, p.key).not.toBeNull();
      expect(validateTheme(JSON.parse(JSON.stringify(next))).errors, p.key).toEqual([]);
      for (const list of [next.templates.product, next.alternates.product.bridal!]) {
        const at = list.findIndex((s) => s.type === "main_product");
        expect(list[at + 1]?.type, p.key).toBe("product_reviews");
        const types = list[at]!.blocks.map((b) => b.type);
        const title = types.indexOf("title");
        expect(types[title + 1], p.key).toBe("rating");
      }
      // Other templates untouched; running it again changes nothing.
      expect(next.templates.home).toBe(t.templates.home);
      expect(addReviewsToTheme(next)).toBeNull();
    }
  });

  it("Add to theme puts each Reviews widget in its place, once, as a valid theme", () => {
    for (const p of PRESETS) {
      let t = p.build();
      for (const w of REVIEW_WIDGETS) {
        const next = addReviewWidget(t, w);
        if (w === "rating" || w === "product_reviews") {
          expect(next, `${p.key} ${w}`).toBeNull(); // presets already carry them
          continue;
        }
        expect(next, `${p.key} ${w}`).not.toBeNull();
        expect(hasReviewWidget(next!, w)).toBe(true);
        expect(addReviewWidget(next!, w), `${p.key} ${w} twice`).toBeNull();
        expect(validateTheme(JSON.parse(JSON.stringify(next))).errors, `${p.key} ${w}`).toEqual([]);
        t = next!;
      }
      expect(t.templates.home.at(-1)!.type).toBe("reviews_badge");
      expect(t.groups.footer[0]!.type).toBe("reviews_popup");
      const page = t.alternates.page[ALL_REVIEWS_TEMPLATE]!.map((s) => s.type);
      expect(page.filter((x) => x === "all_reviews")).toHaveLength(1);
      expect(page.indexOf("all_reviews")).toBe(page.indexOf("main_page") + 1);
      const info = t.templates.product.find((s) => s.type === "main_product")!.blocks;
      const types = info.map((b) => b.type);
      if (types.includes("buy_buttons"))
        expect(types.indexOf("review_highlights")).toBe(types.indexOf("buy_buttons") - 1);
      else expect(types.at(-1)).toBe("review_highlights");
    }
  });

  it("the new Reviews sections start with settings that need no changes", () => {
    for (const type of ["reviews_photos", "reviews_badge", "reviews_popup", "all_reviews"]) {
      expect(SECTIONS[type]!.requires_app).toBe("reviews");
      expect(Object.keys(newSection(type).settings).length).toBeGreaterThan(0);
    }
    expect(newSection("reviews_carousel").settings).toMatchObject({
      style: "cards",
      autoplay: false,
    });
    expect(newSection("product_reviews").settings).toMatchObject({
      sort: "newest",
      show_helpful: true,
    });
  });
});
