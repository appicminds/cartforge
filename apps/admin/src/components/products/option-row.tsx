"use client";

import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { Trash2 } from "lucide-react";
import { Button, Input } from "@cartforge/ui";
import { TagInput } from "@/components/tag-input";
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
function SuggestInput({
  id,
  value,
  onChange,
  suggestions,
  placeholder,
  label,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  suggestions: string[];
  placeholder?: string;
  label: string;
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
        id={id}
        value={value}
        maxLength={60}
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
        onBlur={() => setOpen(false)}
        onKeyDown={onKey}
      />
      {show && (
        <ul
          id={listId}
          role="listbox"
          aria-label={`${label} suggestions`}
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
 * One option in the options editor: a name with suggestions from the product's category
 * (plus common ones), and values suggested from what the store already uses and the
 * category's usual values.
 */
export function OptionRow({
  index,
  name,
  values,
  attributes,
  takenNames,
  onName,
  onValues,
  onRemove,
}: {
  index: number;
  name: string;
  values: string[];
  attributes: TaxonomyAttribute[];
  /** Names the other options already use. */
  takenNames: string[];
  onName: (v: string) => void;
  onValues: (v: string[]) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const used = useUsedOptionValues(name);
  const taken = new Set(takenNames.map(canon));

  const nameSuggestions = useMemo(() => {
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attributes, takenNames.join("|")]);

  const valueSuggestions = useMemo(() => {
    const key = canon(name);
    if (!key) return [];
    const attr = attributes.find((a) => canon(a.name) === key);
    return [...(used.data ?? []), ...(attr?.values ?? []), ...(EXTRA_VALUES[key] ?? [])];
  }, [name, attributes, used.data]);

  const label = name || `Option ${index + 1}`;
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface-sunken/60 p-3 sm:flex-row sm:items-start">
      <div className="flex flex-col gap-1 sm:w-44">
        <label htmlFor={id} className="text-sm text-fg">
          Option {index + 1} name
        </label>
        <SuggestInput
          id={id}
          label={`Option ${index + 1} name`}
          value={name}
          onChange={onName}
          suggestions={nameSuggestions}
          placeholder={nameSuggestions[0] ?? "Option"}
        />
      </div>
      <div className="min-w-0 flex-1">
        <TagInput
          label={`${label} values`}
          values={values}
          onChange={onValues}
          suggestions={valueSuggestions}
          swatch={isColorOption(name) ? swatchFor : undefined}
        />
      </div>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Remove option ${name || index + 1}`}
        className="self-end sm:mt-5 sm:self-start"
        onClick={onRemove}
      >
        <Trash2 aria-hidden />
      </Button>
    </div>
  );
}
