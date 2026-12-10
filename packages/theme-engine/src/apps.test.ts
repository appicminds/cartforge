import { describe, expect, it } from "vitest";
import { PRESETS, SECTIONS, addReviewsToTheme, appAllows, validateTheme } from "./index";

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
});
