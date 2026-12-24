import { REVIEW_STAR_ICONS, type StorefrontStore } from "@cartforge/types";
import { iconMask } from "./review-icons";

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * The Reviews app's branding as CSS variables (empty when it follows the theme).
 * Only a checked hex colour, fixed icon shapes and fixed variable names go in, so it's safe inline.
 */
export function reviewStyleCss(store: Pick<StorefrontStore, "review_style">): string {
  const r = store.review_style;
  if (!r) return "";
  const vars: string[] = [];
  if (r.star_color && HEX.test(r.star_color)) vars.push(`--sf-review-star:${r.star_color}`);
  if (r.font === "heading") vars.push("--sf-review-font:var(--sf-font-heading)");
  if (r.star_icon && r.star_icon !== "star" && REVIEW_STAR_ICONS.includes(r.star_icon))
    vars.push(
      `--sf-review-icon:${iconMask(r.star_icon, true)}`,
      `--sf-review-icon-line:${iconMask(r.star_icon, false)}`,
    );
  return vars.length ? `:root{${vars.join(";")}}` : "";
}
