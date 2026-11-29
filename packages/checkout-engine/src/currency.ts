/**
 * How many decimals each currency's stored minor units have. Fixed here on
 * purpose: Intl's answer comes from the CLDR data bundled with each Node.js
 * build and each browser, and it changes between versions (PKR went from 2 to
 * 0), which would silently multiply or divide stored prices by 100.
 *
 * Every currency not listed has 2. The table matches CLDR 48 (Node 22.23),
 * which is what stored prices were written with.
 */
const ZERO = [
  "AFN", "ALL", "BIF", "CLP", "COP", "DJF", "GNF", "HUF", "IDR", "IQD", "IRR",
  "ISK", "JPY", "KMF", "KPW", "KRW", "LAK", "LBP", "MGA", "MMK", "PKR", "PYG",
  "RWF", "SLL", "SOS", "SYP", "UGX", "VND", "VUV", "XAF", "XOF", "XPF", "YER",
]; // prettier-ignore
const THREE = ["BHD", "JOD", "KWD", "LYD", "OMR", "TND"];

const DIGITS: Readonly<Record<string, number>> = Object.freeze({
  ...Object.fromEntries(ZERO.map((c) => [c, 0])),
  ...Object.fromEntries(THREE.map((c) => [c, 3])),
});

/** Number of minor-unit digits for an ISO 4217 currency (USD 2, PKR 0, KWD 3). */
export function minorDigits(currency: string): number {
  return DIGITS[currency.toUpperCase()] ?? 2;
}

/**
 * Minor units → "$19.99", "PKR 4,799", "KWD 1.500". The decimals are set
 * explicitly so the result is the same on every server and in every browser.
 */
export function formatMinorUnits(
  minor: number | bigint,
  currency: string,
  locale?: string,
): string {
  const digits = minorDigits(currency);
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(Number(minor) / 10 ** digits);
  } catch {
    return `${currency} ${(Number(minor) / 10 ** digits).toFixed(digits)}`;
  }
}
