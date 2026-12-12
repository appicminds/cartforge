import type { StorefrontStore } from "@cartforge/types";

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * The Reviews app's branding as CSS variables (empty when it follows the theme).
 * Only a checked hex colour and a fixed variable name go in, so it's safe inline.
 */
export function reviewStyleCss(store: Pick<StorefrontStore, "review_style">): string {
  const r = store.review_style;
  if (!r) return "";
  const vars: string[] = [];
  if (r.star_color && HEX.test(r.star_color)) vars.push(`--sf-review-star:${r.star_color}`);
  if (r.font === "heading") vars.push("--sf-review-font:var(--sf-font-heading)");
  return vars.length ? `:root{${vars.join(";")}}` : "";
}
