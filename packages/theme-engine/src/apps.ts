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

/** Reviews widgets the app's gallery can add (Settings → Look → Widgets, docs/APPS.md §6.4). */
export const REVIEW_WIDGETS = [
  "product_reviews",
  "rating",
  "reviews_carousel",
  "reviews_photos",
  "reviews_badge",
  "reviews_popup",
  "all_reviews",
  "review_highlights",
] as const;
export type ReviewWidget = (typeof REVIEW_WIDGETS)[number];

/** Where "Add to theme" puts each widget. */
export const REVIEW_WIDGET_PLACES: Record<ReviewWidget, "product" | "home" | "footer" | "page"> = {
  product_reviews: "product",
  rating: "product",
  reviews_carousel: "home",
  reviews_photos: "home",
  reviews_badge: "home",
  reviews_popup: "footer",
  all_reviews: "page",
  review_highlights: "product",
};

/** The page template the All reviews page uses (`pages.template_suffix`). */
export const ALL_REVIEWS_TEMPLATE = "reviews";

/** Is the widget somewhere in the theme already? */
export function hasReviewWidget(data: ThemeData, widget: ReviewWidget): boolean {
  switch (widget) {
    case "rating":
      return (data.templates.product ?? []).some(
        (s) => s.type === "main_product" && s.blocks.some((b) => b.type === "rating"),
      );
    case "product_reviews":
      return (data.templates.product ?? []).some((s) => s.type === "product_reviews");
    case "review_highlights":
      return (data.templates.product ?? []).some(
        (s) => s.type === "main_product" && s.blocks.some((b) => b.type === "review_highlights"),
      );
    case "reviews_popup":
      return (data.groups.footer ?? []).some((s) => s.type === "reviews_popup");
    case "all_reviews":
      return (data.alternates?.page?.[ALL_REVIEWS_TEMPLATE] ?? []).some(
        (s) => s.type === "all_reviews",
      );
    default:
      return (data.templates.home ?? []).some((s) => s.type === widget);
  }
}

/**
 * "Add to theme": the product widgets go on the product page (as on install), the
 * carousel, photos and badge at the end of the home page, the popup in the footer (so it
 * can show on every page), and All reviews in the "reviews" page template. A widget that
 * is already there is left alone (null). Nothing else in the theme changes.
 */
export function addReviewWidget(data: ThemeData, widget: ReviewWidget): ThemeData | null {
  if (hasReviewWidget(data, widget)) return null;
  switch (REVIEW_WIDGET_PLACES[widget]) {
    case "product":
      return widget === "review_highlights" ? addHighlights(data) : addReviewsToTheme(data);
    case "footer":
      return {
        ...data,
        groups: { ...data.groups, footer: [newSection(widget), ...(data.groups.footer ?? [])] },
      };
    case "page": {
      // A new template starts as a copy of the page template (it keeps the page's own
      // title and text), with All reviews after the page's main section.
      const base = structuredClone(
        data.alternates?.page?.[ALL_REVIEWS_TEMPLATE] ?? data.templates.page ?? [],
      );
      const main = base.findIndex((s) => s.type === "main_page");
      base.splice(main < 0 ? base.length : main + 1, 0, newSection(widget));
      return {
        ...data,
        alternates: {
          ...data.alternates,
          page: { ...data.alternates?.page, [ALL_REVIEWS_TEMPLATE]: base },
        },
      };
    }
    default:
      return {
        ...data,
        templates: {
          ...data.templates,
          home: [...(data.templates.home ?? []), newSection(widget)],
        },
      };
  }
}

/**
 * Review highlights go in the product details just above the buy button (or at the end), in
 * the product template and its alternates that don't have them yet.
 */
function addHighlights(data: ThemeData): ThemeData | null {
  const main = SECTIONS.main_product!;
  let changed = false;
  const fix = (list: SectionInstance[]): SectionInstance[] =>
    list.map((s) => {
      if (s.type !== "main_product" || s.blocks.some((b) => b.type === "review_highlights"))
        return s;
      const blocks = [...s.blocks];
      const buy = blocks.findIndex((b) => b.type === "buy_buttons");
      blocks.splice(buy < 0 ? blocks.length : buy, 0, newBlock(main, "review_highlights"));
      changed = true;
      return { ...s, blocks };
    });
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
