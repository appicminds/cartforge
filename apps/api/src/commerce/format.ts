import { formatMinorUnits } from "@cartforge/checkout-engine";

/** Money for server-written messages ("$19.99"). Display formatting otherwise happens in the UI. */
export function formatMinor(minor: number, currency: string, locale = "en-US"): string {
  return formatMinorUnits(minor, currency, locale);
}
