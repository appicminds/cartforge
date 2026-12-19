"use client";

import { useMemo, useState, type InputHTMLAttributes, type KeyboardEvent, type Ref } from "react";
import { Input } from "@cartforge/ui";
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
  ...rest
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  suggestions: string[];
  placeholder?: string;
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
  const show = open && matches.length > 0;

  const pick = (s: string) => {
    onChange(s);
    setOpen(false);
    setActive(-1);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (show && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const n = matches.length;
      setActive((a) => (e.key === "ArrowDown" ? (a + 1 >= n ? 0 : a + 1) : a <= 0 ? n - 1 : a - 1));
    } else if (show && e.key === "Enter" && active >= 0) {
      e.preventDefault();
      pick(matches[active]!);
    } else if (show && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className="relative">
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
      {show && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Suggestions"
          className="absolute top-full z-20 mt-1 max-h-64 w-full min-w-44 overflow-auto rounded-lg border border-border bg-surface p-1 shadow-lg"
        >
          {matches.map((s, i) => (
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
              className={`cursor-pointer rounded-md px-2 py-1.5 text-sm ${i === active ? "bg-surface-sunken" : ""}`}
            >
              {s}
            </li>
          ))}
        </ul>
      )}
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
): { names: string[]; values: string[] } {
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
    for (const v of [...(used.data ?? []), ...(attr?.values ?? []), ...(EXTRA_VALUES[key] ?? [])])
      if (!out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
    return out;
  }, [name, attributes, used.data]);

  return { names, values };
}

export { isColorOption, swatchFor };
