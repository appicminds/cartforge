/**
 * Variant reconciliation (PRD §8.4 F): given the requested options and the
 * product's existing variants, decide which variants are kept (and keep their
 * SKU/price/stock), created or removed. Never silently overwrites: existing
 * variants are matched by option values, not by position.
 *
 * Matching rules:
 *  - Same options: a variant keeps its combination when all its values still exist.
 *  - Option added: existing variants take the new option's FIRST value.
 *  - Option removed: variants are projected onto the remaining options; when
 *    several collapse onto one combination, the first (by position) is kept.
 *  - Simple → variable: the default variant becomes the first combination.
 *  - Variable → simple (no options): the first variant is kept as the default.
 *
 * Variants don't have to cover every combination (a merchant can delete "Navy / S"
 * on its own). So a missing combination is only created when it uses a value that
 * no existing variant has (a value or option just added), and the rest of it matches
 * a variant that exists: adding size XL creates "Navy / XL" next to "Navy / M", but
 * the deleted "Navy / S" stays deleted. Combinations in `deleted` are removed (or
 * never created).
 */
export interface OptionInput {
  name: string;
  values: string[];
}

export interface ExistingVariant {
  id: string;
  title: string;
  position: number;
  /** option name → value; empty for a default variant */
  values: Record<string, string>;
}

/** One value per option, in option order. */
export type Combination = string[];

export interface PlannedKeep {
  variant_id: string;
  from_title: string;
  combination: Combination;
}

export interface Plan {
  keep: PlannedKeep[];
  create: Combination[];
  remove: ExistingVariant[];
  /** All resulting combinations (kept and created) in display order. */
  ordered: Combination[];
}

const norm = (s: string) => s.trim().toLowerCase();

export function combinations(options: OptionInput[]): Combination[] {
  if (!options.length) return [[]];
  return options.reduce<Combination[]>(
    (acc, opt) => acc.flatMap((c) => opt.values.map((v) => [...c, v])),
    [[]],
  );
}

/** Number of combinations the options allow (an upper bound on the variant count). */
export const combinationCount = (options: OptionInput[]) =>
  options.reduce((n, o) => n * o.values.length, options.length ? 1 : 0);

export const comboKey = (c: Combination) => c.map(norm).join("\u0000");
export const comboTitle = (c: Combination) => (c.length ? c.join(" / ") : "Default");

export interface PlanOptions {
  /** Combinations the merchant deleted: removed if they exist, never created. */
  deleted?: Combination[];
}

export function planVariants(
  options: OptionInput[],
  existing: ExistingVariant[],
  planOpts: PlanOptions = {},
): Plan {
  const all = combinations(options);
  const byKey = new Map(all.map((c) => [comboKey(c), c]));
  const sorted = [...existing].sort((a, b) => a.position - b.position);
  const deleted = new Set((planOpts.deleted ?? []).map(comboKey));

  const mapped: { v: ExistingVariant; target: Combination | undefined }[] = [];
  const claimed = new Set<string>();

  for (const v of sorted) {
    const lookup = new Map(Object.entries(v.values).map(([k, val]) => [norm(k), val]));
    let target: Combination | undefined;
    if (!options.length) {
      // Becoming simple: only the first variant survives (as the default).
      target = claimed.size === 0 ? [] : undefined;
    } else if (lookup.size === 0) {
      // Default variant of a simple product → first combination.
      target = all[0];
    } else {
      const candidate = options.map((o) => {
        const have = lookup.get(norm(o.name));
        if (have === undefined) return o.values[0]!; // option added → first value
        return o.values.find((x) => norm(x) === norm(have)) ?? null; // value must still exist
      });
      target = candidate.every((x): x is string => x !== null)
        ? byKey.get(comboKey(candidate))
        : undefined;
    }
    if (target && claimed.has(comboKey(target))) target = undefined;
    if (target) claimed.add(comboKey(target));
    mapped.push({ v, target });
  }

  // Values some existing variant has, per option (before deletions, so deleting the
  // last "Navy" variant doesn't make Navy look new and bring its variants back).
  const known = options.map(() => new Set<string>());
  for (const m of mapped) m.target?.forEach((val, i) => known[i]!.add(norm(val)));

  const keep: PlannedKeep[] = [];
  const remove: ExistingVariant[] = [];
  for (const { v, target } of mapped) {
    if (target && !deleted.has(comboKey(target)))
      keep.push({ variant_id: v.id, from_title: v.title, combination: target });
    else remove.push(v);
  }

  // A missing combination is created when it has a new value and the rest of it
  // matches a variant that stays.
  const keptShapes = keep.map((k) => k.combination.map(norm));
  const create = all.filter((c) => {
    const key = comboKey(c);
    if (claimed.has(key) || deleted.has(key)) return false;
    const fresh = c.map((val, i) => !known[i]!.has(norm(val)));
    if (!fresh.some(Boolean)) return false;
    if (!keptShapes.length) return true;
    return keptShapes.some((shape) => shape.every((val, i) => fresh[i] || val === norm(c[i]!)));
  });

  const kept = new Set(keep.map((k) => comboKey(k.combination)));
  const created = new Set(create.map(comboKey));
  const ordered = all.filter((c) => kept.has(comboKey(c)) || created.has(comboKey(c)));
  return { keep, create, remove, ordered };
}

/** The options without values no variant uses (they'd show as unavailable in the store). */
export function usedOptions<T extends OptionInput>(options: T[], ordered: Combination[]): T[] {
  if (!options.length || !ordered.length) return options;
  return options.map((o, i) => {
    const used = new Set(ordered.map((c) => norm(c[i]!)));
    return { ...o, values: o.values.filter((v) => used.has(norm(v))) };
  });
}

export interface Renames {
  options: { from: string; to: string }[];
  /** `option` is the option's new name. */
  values: { option: string; from: string; to: string }[];
}

/**
 * Applies in-place renames to existing variants before planning, so a renamed
 * option ("Colour" → "Color") or value ("M" → "Medium") keeps its variants
 * (SKU, price, stock) instead of removing and re-creating them.
 */
export function applyRenames(existing: ExistingVariant[], renames?: Renames): ExistingVariant[] {
  if (!renames || (!renames.options.length && !renames.values.length)) return existing;
  const optionTo = new Map(renames.options.map((r) => [norm(r.from), r.to]));
  const valueTo = new Map(
    renames.values.map((r) => [`${norm(r.option)}\u0000${norm(r.from)}`, r.to]),
  );
  return existing.map((v) => ({
    ...v,
    values: Object.fromEntries(
      Object.entries(v.values).map(([name, value]) => {
        const nextName = optionTo.get(norm(name)) ?? name;
        const nextValue = valueTo.get(`${norm(nextName)}\u0000${norm(value)}`) ?? value;
        return [nextName, nextValue];
      }),
    ),
  }));
}
