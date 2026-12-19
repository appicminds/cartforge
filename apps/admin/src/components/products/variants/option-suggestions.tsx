"use client";

import {
  useMemo,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type Ref,
} from "react";
import { Plus } from "lucide-react";
import { Floating, Input } from "@cartforge/ui";
import { EmptySwatch, Swatch } from "@/components/tag-input";
import {
  COMMON_OPTIONS,
  EXTRA_VALUES,
  isColorOption,
  swatchFor,
  useUsedOptionValues,
  type TaxonomyAttribute,
} from "@/lib/taxonomy";

/** Option names that mean the same thing ("Colour" picks up the taxonomy's "Color"). */
const ALIASES: Record<string, string> = { colour: "color", colours: "color", colors: "color" };
const canon = (s: string) => {
  const k = s.trim().toLowerCase();
  return ALIASES[k] ?? k;
};

/** Category attributes that describe a product but are rarely what shoppers choose. */
const NOT_VARIANTS = new Set(["age group", "target gender", "size type"]);
/** Shown first when the category has them. */
const FIRST = ["size", "color", "length", "fabric", "material"];

/** A text input with a list of suggestions; anything typed is kept as is. */
export function SuggestInput({
  id,
  value,
  onChange,
  suggestions,
  placeholder,
  swatch,
  create,
  ...rest
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  suggestions: string[];
  placeholder?: string;
  /** A colour dot for a suggestion (colour options). */
  swatch?: (s: string) => string | undefined;
  /**
   * A last row for what was typed when it isn't in the list ("Add color “Teal”"): `label`
   * says what picking it does; return null for no such row.
   */
  create?: { label: (typed: string) => string | null; onPick: (typed: string) => void };
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "id"> & {
    ref?: Ref<HTMLInputElement>;
  }) {
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const q = value.trim().toLowerCase();
  const matches = suggestions
    .filter((s) => s.toLowerCase() !== q && (!q || s.toLowerCase().includes(q)))
    .slice(0, 8);
  const exact = suggestions.some((s) => s.toLowerCase() === q);
  const createLabel = create && q && !exact ? create.label(value.trim()) : null;
  /** Rows: the matches, then the "create" row (index matches.length). */
  const count = matches.length + (createLabel ? 1 : 0);
  const show = open && count > 0;
  const box = useRef<HTMLDivElement>(null);

  const pick = (s: string) => {
    onChange(s);
    setOpen(false);
    setActive(-1);
  };
  const choose = (i: number) => {
    if (i < matches.length) pick(matches[i]!);
    else if (createLabel && create) {
      setOpen(false);
      setActive(-1);
      create.onPick(value.trim());
    }
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (show && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const n = count;
      setActive((a) => (e.key === "ArrowDown" ? (a + 1 >= n ? 0 : a + 1) : a <= 0 ? n - 1 : a - 1));
    } else if (show && e.key === "Enter" && active >= 0) {
      e.preventDefault();
      choose(active);
    } else if (show && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div ref={box} className="relative">
      <Input
        {...rest}
        id={id}
        value={value}
        maxLength={rest.maxLength ?? 60}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={show && active >= 0 ? `${listId}-${active}` : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={(e) => {
          setOpen(false);
          rest.onBlur?.(e);
        }}
        onKeyDown={(e) => {
          onKey(e);
          if (!e.defaultPrevented) rest.onKeyDown?.(e);
        }}
      />
      <Floating anchor={box} open={show} maxHeight={256} className="min-w-44">
        <ul id={listId} role="listbox" aria-label="Suggestions">
          {matches.map((s, i) => {
            const c = swatch?.(s);
            return (
              <li
                key={s}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(s);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${i === active ? "bg-surface-sunken" : ""}`}
              >
                {swatch && (c ? <Swatch color={c} /> : <EmptySwatch />)}
                {s}
              </li>
            );
          })}
          {createLabel && (
            <li
              id={`${listId}-${matches.length}`}
              role="option"
              aria-selected={active === matches.length}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(matches.length);
              }}
              onMouseEnter={() => setActive(matches.length)}
              className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-primary ${active === matches.length ? "bg-surface-sunken" : ""} ${matches.length ? "mt-1 border-t border-border pt-2" : ""}`}
            >
              <Plus aria-hidden className="size-3.5" />
              {createLabel}
            </li>
          )}
        </ul>
      </Floating>
    </div>
  );
}

/**
 * Suggestions for one option: names from the product's category (plus common ones) that
 * the other options don't use, and values the store already uses or the category lists.
 */
export function useOptionSuggestions(
  name: string,
  attributes: TaxonomyAttribute[],
  takenNames: string[],
): { names: string[]; values: string[]; swatches: Record<string, string> } {
  const used = useUsedOptionValues(name);
  const takenKey = takenNames.map(canon).join("|");

  const names = useMemo(() => {
    const taken = new Set(takenKey.split("|"));
    const out: string[] = [];
    const fit = attributes.map((a) => a.name).filter((n) => !NOT_VARIANTS.has(canon(n)));
    const rank = (n: string) => {
      const i = FIRST.indexOf(canon(n));
      return i < 0 ? FIRST.length : i;
    };
    fit.sort((a, b) => rank(a) - rank(b));
    for (const n of [...fit, ...COMMON_OPTIONS])
      if (!taken.has(canon(n)) && !out.some((x) => canon(x) === canon(n))) out.push(n);
    return out;
  }, [attributes, takenKey]);

  const values = useMemo(() => {
    const key = canon(name);
    if (!key) return [];
    const attr = attributes.find((a) => canon(a.name) === key);
    const out: string[] = [];
    for (const v of [
      ...(used.data?.values ?? []),
      ...(attr?.values ?? []),
      ...(EXTRA_VALUES[key] ?? []),
    ])
      if (!out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
    return out;
  }, [name, attributes, used.data]);

  const swatches = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [v, hex] of Object.entries(used.data?.swatches ?? {})) out[v.toLowerCase()] = hex;
    return out;
  }, [used.data]);

  return { names, values, swatches };
}

export { isColorOption, swatchFor };
