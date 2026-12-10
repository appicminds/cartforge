import { formatMinorUnits } from "@cartforge/checkout-engine";
/** Minor units → localized currency string, with each currency's fixed decimals (PKR 0, USD 2, KWD 3). */
export function formatMoney(minor: number, currency: string, locale = "en-US"): string {
  return formatMinorUnits(minor, currency, locale);
}

export interface PriceView {
  /** "$19.99" or "From $19.99" */
  label: string;
  compareAt: string | null;
  onSale: boolean;
}

export function priceView(
  p: {
    price_min_minor: number | null;
    price_max_minor: number | null;
    compare_at_min_minor: number | null;
  },
  currency: string,
  locale?: string,
): PriceView | null {
  if (p.price_min_minor === null) return null;
  const min = formatMoney(p.price_min_minor, currency, locale);
  const ranged = p.price_max_minor !== null && p.price_max_minor !== p.price_min_minor;
  const onSale = p.compare_at_min_minor !== null && p.compare_at_min_minor > p.price_min_minor;
  return {
    label: ranged ? `From ${min}` : min,
    compareAt: onSale && !ranged ? formatMoney(p.compare_at_min_minor!, currency, locale) : null,
    onSale,
  };
}

/** Whole percent off (20 for −20%), or null when the product isn't discounted. */
export function discountPercent(p: {
  price_min_minor: number | null;
  compare_at_min_minor: number | null;
}): number | null {
  const { price_min_minor: price, compare_at_min_minor: was } = p;
  if (price === null || was === null || was <= price || was <= 0) return null;
  const pct = Math.round(((was - price) / was) * 100);
  return pct >= 1 ? pct : null;
}
