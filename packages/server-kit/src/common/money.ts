import { formatMinorUnits } from "@cartforge/checkout-engine";

/** "€48.00" / "¥4,800" / "KD 1.500" from integer minor units, using the currency's own decimals. */
export function formatMoney(minor: number | bigint, currency: string, locale = "en-US"): string {
  return formatMinorUnits(minor, currency, locale);
}
