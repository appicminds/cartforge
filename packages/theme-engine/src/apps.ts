import { SECTIONS } from "./sections";
import { newBlock, newSection, type SectionInstance, type ThemeData } from "./theme";

/**
 * Reviews app, on first install: put the Star rating block under the product title
 * and the Product reviews section under the product details, in the product template
 * and its alternates. Leaves templates that already have them alone. Returns the new
 * data, or null when nothing changed. Both pieces are hidden whenever the app isn't
 * installed, so presets carry them too (with fixed ids, so a preset builds the same
 * each time).
 */
export function addReviewsToTheme(data: ThemeData, fixedIds = false): ThemeData | null {
  const main = SECTIONS.main_product!;
  let changed = false;
  const fix = (list: SectionInstance[]): SectionInstance[] => {
    const at = list.findIndex((s) => s.type === "main_product");
    if (at < 0) return list;
    const out = [...list];
    const m = out[at]!;
    if (!m.blocks.some((b) => b.type === "rating")) {
      const title = m.blocks.findIndex((b) => b.type === "title");
      const blocks = [...m.blocks];
      const block = newBlock(main, "rating");
      blocks.splice(
        title < 0 ? 0 : title + 1,
        0,
        fixedIds ? { ...block, id: "star-rating" } : block,
      );
      out[at] = { ...m, blocks };
      changed = true;
    }
    if (!out.some((s) => s.type === "product_reviews")) {
      const section = newSection("product_reviews");
      out.splice(at + 1, 0, fixedIds ? { ...section, id: "product-reviews" } : section);
      changed = true;
    }
    return out;
  };
  const next: ThemeData = {
    ...data,
    templates: { ...data.templates, product: fix(data.templates.product ?? []) },
    alternates: {
      ...data.alternates,
      product: Object.fromEntries(
        Object.entries(data.alternates?.product ?? {}).map(([k, v]) => [k, fix(v)]),
      ),
    },
  };
  return changed ? next : null;
}
