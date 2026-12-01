import {
  currencyExponent,
  formatMoney,
  minorToDecimalString,
  parseMoneyToMinor,
} from "@cartforge/validation";
import type { PosBootstrap } from "@cartforge/types";

/** Money in the store's currency and locale. */
export function moneyFor(store: PosBootstrap["store"]) {
  return {
    format: (minor: number) => formatMoney(minor, store.currency, store.locale),
    /** "1,250.50" → 125050; null when it isn't an amount. */
    parse: (input: string) => parseMoneyToMinor(input, store.currency),
    input: (minor: number) => minorToDecimalString(minor, store.currency),
    currency: store.currency,
  };
}

export type Money = ReturnType<typeof moneyFor>;

/** Notes customers usually hand over, for quick cash buttons (amounts in minor units). */
export function quickCash(dueMinor: number, currency: string): number[] {
  const scale = 10 ** currencyExponent(currency);
  const notes = ["PKR", "INR", "BDT", "LKR", "NPR"].includes(currency)
    ? [10, 20, 50, 100, 500, 1000, 5000]
    : [1, 5, 10, 20, 50, 100];
  const options = new Set<number>([dueMinor]);
  for (const n of notes) {
    const up = Math.ceil(dueMinor / (n * scale)) * n * scale;
    if (up > dueMinor) options.add(up);
    if (options.size >= 4) break;
  }
  return [...options].sort((a, b) => a - b);
}
