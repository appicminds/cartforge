import { textOn } from "@cartforge/theme-engine";
import type { ReviewsSettings } from "@cartforge/validation";
import type { EmailBrand } from "@cartforge/server-kit/mail/layout";

/**
 * Review emails in the store's look: the live theme's colours and logo (StoreBrand),
 * with the button colour from Reviews → Settings → Branding when the merchant set one.
 */
export function reviewEmailBrand(brand: EmailBrand, s: Pick<ReviewsSettings, "brand_color">) {
  if (!s.brand_color) return brand;
  return { ...brand, color: s.brand_color, colorText: textOn(s.brand_color) };
}
