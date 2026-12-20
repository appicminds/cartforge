"use client";

import {
  useMemo,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type Ref,
} from "react";
import { Check, Plus } from "lucide-react";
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

/** A titled part of the list ("Your colors", "Standard colors"). */
export interface SuggestionGroup {
  label?: string;
  items: string[];
}

/**
 * A text input with a list of suggestions; anything typed is kept as is.
 *
 * With `multi`, the list is a checklist (Shopify's value picker): picking ticks or unticks
 * a suggestion and the list stays open, and what's typed narrows the list. `create` adds a
 * row pinned under the list ("Add new color").
 */
export function SuggestInput({
  id,
  value,
  onChange,
  suggestions,
  groups: groupsProp,
  placeholder,
  swatch,
  create,
  multi,
  listLabel = "Suggestions",
  ...rest
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  suggestions?: string[];
  /** Suggestions in titled parts, in place of `suggestions`. */
  groups?: SuggestionGroup[];
  placeholder?: string;
  /** A colour dot for a suggestion (colour options). */
  swatch?: (s: string) => string | undefined;
  /**
   * A row pinned under the list ("Add color “Teal”", "Add new color"): `label` gets what
   * was typed and says what picking it does; return null for no such row.
   */
  create?: { label: (typed: string) => string | null; onPick: (typed: string) => void };
  /** Tick several: which are ticked, and what picking one does. */
  multi?: { checked: (s: string) => boolean; toggle: (s: string) => void };
  listLabel?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "id"> & {
    ref?: Ref<HTMLInputElement>;
  }) {
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const q = value.trim().toLowerCase();
  const all = groupsProp ?? [{ items: suggestions ?? [] }];
  // A checklist shows everything that matches (ticked ones too); a plain list hides what's
  // typed already and keeps to a few rows.
  let left = multi ? Infinity : 8;
  const groups = all
    .map((g) => {
      const items = g.items
        .filter((s) =>
          multi
            ? !q || s.toLowerCase().includes(q)
            : s.toLowerCase() !== q && (!q || s.toLowerCase().includes(q)),
        )
        .slice(0, Math.max(0, left));
      left -= items.length;
      return { ...g, items };
    })
    .filter((g) => g.items.length);
  const matches = groups.flatMap((g) => g.items);
  const createLabel = create ? create.label(value.trim()) : null;
  /** Rows: the matches, then the "create" row (index matches.length). */
  const count = matches.length + (createLabel ? 1 : 0);
  const show = open && count > 0;
  const box = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const pick = (s: string) => {
    if (multi) return multi.toggle(s);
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
  const moveTo = (i: number) => {
    setActive(i);
    listRef.current
      ?.querySelector(`#${CSS.escape(`${listId}-${i}`)}`)
      ?.scrollIntoView({ block: "nearest" });
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (show && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const n = count;
      const a = active;
      moveTo(e.key === "ArrowDown" ? (a + 1 >= n ? 0 : a + 1) : a <= 0 ? n - 1 : a - 1);
    } else if (show && e.key === "Enter" && active >= 0) {
      e.preventDefault();
      choose(active);
    } else if (show && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  const row = (s: string, i: number) => {
    const c = swatch?.(s);
    const on = multi?.checked(s) ?? i === active;
    return (
      <div
        key={s}
        id={`${listId}-${i}`}
        role="option"
        aria-selected={on}
        onMouseDown={(e) => {
          e.preventDefault();
          pick(s);
        }}
        onMouseEnter={() => setActive(i)}
        className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${i === active ? "bg-surface-sunken" : ""}`}
      >
        {multi && (
          <span
            aria-hidden
            className={`flex size-4 shrink-0 items-center justify-center rounded border ${on ? "border-primary bg-primary text-primary-fg" : "border-border-strong bg-surface"}`}
          >
            {on && <Check className="size-3" />}
          </span>
        )}
        {swatch && (c ? <Swatch color={c} /> : <EmptySwatch />)}
        {s}
      </div>
    );
  };

  let n = 0;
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
        onClick={() => setOpen(true)}
        onBlur={(e) => {
          setOpen(false);
          rest.onBlur?.(e);
        }}
        onKeyDown={(e) => {
          onKey(e);
          if (!e.defaultPrevented) rest.onKeyDown?.(e);
        }}
      />
      <Floating
        anchor={box}
        open={show}
        maxHeight={multi ? 340 : 256}
        className="flex min-w-52 flex-col overflow-hidden p-0"
      >
        <div
          id={listId}
          role="listbox"
          aria-label={listLabel}
          aria-multiselectable={multi ? true : undefined}
          className="flex min-h-0 flex-1 flex-col"
        >
          {matches.length > 0 && (
            <div ref={listRef} className="min-h-0 flex-1 overflow-auto p-1">
              {groups.map((g, gi) => {
                const head = g.label ? `${listId}-g${gi}` : undefined;
                return (
                  <div key={g.label ?? gi} role="group" aria-labelledby={head}>
                    {g.label && (
                      <div
                        id={head}
                        role="presentation"
                        className={`px-2 pb-1 text-xs font-medium text-fg-muted ${gi ? "pt-2" : "pt-1"}`}
                      >
                        {g.label}
                      </div>
                    )}
                    {g.items.map((s) => row(s, n++))}
                  </div>
                );
              })}
            </div>
          )}
          {createLabel && (
            <div className={`shrink-0 p-1 ${matches.length ? "border-t border-border" : ""}`}>
              <div
                id={`${listId}-${matches.length}`}
                role="option"
                aria-selected={active === matches.length}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(matches.length);
                }}
                onMouseEnter={() => setActive(matches.length)}
                className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-primary ${active === matches.length ? "bg-surface-sunken" : ""}`}
              >
                <Plus aria-hidden className="size-3.5" />
                {createLabel}
              </div>
            </div>
          )}
        </div>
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
