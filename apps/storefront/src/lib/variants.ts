import type { StorefrontVariant } from "@cartforge/types";

export type Selection = Record<string, string>;

export const selectionOf = (v: StorefrontVariant): Selection =>
  Object.fromEntries(v.options.map((o) => [o.option, o.value]));

/** The variant matching every selected option, if that combination exists. */
export function findVariant(
  variants: StorefrontVariant[],
  sel: Selection,
): StorefrontVariant | undefined {
  return variants.find((v) => v.options.every((o) => sel[o.option] === o.value));
}

/** Starting variant: the one in the URL, else the first available, else the first. */
export function initialVariant(
  variants: StorefrontVariant[],
  requestedId?: string | null,
): StorefrontVariant | undefined {
  return (
    variants.find((v) => v.id === requestedId) ?? variants.find((v) => v.available) ?? variants[0]
  );
}

export type ValueState = "available" | "sold_out" | "unavailable";

/** Variants that agree with every option chosen so far (options not chosen yet match any value). */
export const matching = (variants: StorefrontVariant[], sel: Selection): StorefrontVariant[] =>
  variants.filter((v) =>
    Object.entries(sel).every(([name, val]) =>
      v.options.some((o) => o.option === name && o.value === val),
    ),
  );

/**
 * State of `value` for `option` given the other choices so far (some may not be made yet):
 * whether picking it can still land on a purchasable variant, only sold-out ones, or none.
 */
export function valueState(
  variants: StorefrontVariant[],
  sel: Selection,
  option: string,
  value: string,
): ValueState {
  const vs = matching(variants, { ...sel, [option]: value });
  if (!vs.length) return "unavailable";
  return vs.some((v) => v.available) ? "available" : "sold_out";
}

/**
 * Choosing `value` for `option`: kept with the other choices when some variant has them all,
 * else the other choices are dropped (the shopper picks them again).
 */
export function pickValue(
  variants: StorefrontVariant[],
  sel: Selection,
  option: string,
  value: string,
): Selection {
  const next = { ...sel, [option]: value };
  return matching(variants, next).length ? next : { [option]: value };
}

/** Options with a single value: chosen from the start (nothing to pick). */
export function fixedChoices(options: { name: string; values: string[] }[]): Selection {
  return Object.fromEntries(
    options.filter((o) => o.values.length === 1).map((o) => [o.name, o.values[0]!]),
  );
}

/** Picking a value that doesn't combine with the rest jumps to the closest real variant. */
export function choose(
  variants: StorefrontVariant[],
  sel: Selection,
  option: string,
  value: string,
): StorefrontVariant | undefined {
  const next = { ...sel, [option]: value };
  const exact = findVariant(variants, next);
  if (exact) return exact;
  const candidates = variants.filter((v) =>
    v.options.some((o) => o.option === option && o.value === value),
  );
  const score = (v: StorefrontVariant) =>
    v.options.filter((o) => next[o.option] === o.value).length + (v.available ? 0.5 : 0);
  return candidates.sort((a, b) => score(b) - score(a))[0];
}
