"use client";

import { useId, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { Button, Input } from "@cartforge/ui";
import { useDebounced } from "@/lib/use-debounced";
import { useCategorySearch, useCategorySuggestions, type TaxonomyCategory } from "@/lib/taxonomy";

/** "Apparel & Accessories > Clothing > Abayas" → "Apparel & Accessories › Clothing". */
const parentPath = (c: TaxonomyCategory) => c.full_name.split(" > ").slice(0, -1).join(" › ");

/**
 * The product's standard category (Shopify's open product taxonomy). It's guessed from the
 * title and drives the option and value suggestions under Variants. It's separate from the
 * store's own categories.
 */
export function CategoryField({
  value,
  onChange,
  title,
  disabled,
}: {
  value: TaxonomyCategory | null;
  onChange: (v: TaxonomyCategory | null) => void;
  /** The product title, for suggestions. */
  title: string;
  disabled?: boolean;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState(false);
  const search = useCategorySearch(useDebounced(q, 250));
  const suggested = useCategorySuggestions(useDebounced(value ? "" : title, 500));
  const picking = !value || editing;

  const pick = (c: TaxonomyCategory) => {
    onChange(c);
    setQ("");
    setEditing(false);
  };

  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <label htmlFor={id} className="text-fg">
        Product category
      </label>
      {value && !editing && (
        <div className="flex items-start gap-2 rounded-lg border border-border px-3 py-2">
          <div className="min-w-0 flex-1">
            <div className="font-medium text-fg">{value.name}</div>
            {parentPath(value) && (
              <div className="truncate text-xs text-fg-subtle" title={value.full_name}>
                {parentPath(value)}
              </div>
            )}
          </div>
          {!disabled && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                Change
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Remove category"
                onClick={() => onChange(null)}
              >
                <X aria-hidden />
              </Button>
            </>
          )}
        </div>
      )}
      {picking && (
        <>
          <Input
            id={id}
            value={q}
            disabled={disabled}
            placeholder="Search, e.g. abaya, perfume, scarf"
            autoComplete="off"
            autoFocus={editing}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && editing) {
                e.stopPropagation();
                setEditing(false);
                setQ("");
              }
              if (e.key === "Enter") e.preventDefault(); // don't submit the product form
            }}
          />
          {q.trim().length > 1 && (
            <ul
              aria-label="Matching categories"
              className="max-h-60 overflow-auto rounded-lg border border-border p-1"
            >
              {search.isFetching && !search.data && (
                <li className="px-2 py-1.5 text-fg-subtle">Searching…</li>
              )}
              {search.data?.length === 0 && (
                <li className="px-2 py-1.5 text-fg-subtle">No matching categories</li>
              )}
              {search.data?.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => pick(c)}
                    className="flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left hover:bg-surface-sunken"
                  >
                    <span className="text-fg">{c.name}</span>
                    <span className="text-xs text-fg-subtle">{parentPath(c)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!q.trim() && !!suggested.data?.length && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-xs text-fg-subtle">
                <Sparkles aria-hidden className="size-3" /> Suggested
              </span>
              {suggested.data.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={disabled}
                  title={c.full_name}
                  onClick={() => pick(c)}
                  className="rounded-full border border-border px-2.5 py-0.5 text-xs text-fg hover:bg-surface-sunken"
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
          {editing && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => {
                setEditing(false);
                setQ("");
              }}
            >
              Cancel
            </Button>
          )}
        </>
      )}
      <span className="text-xs text-fg-subtle">
        A standard category, used to suggest options like Size and Color with their usual values.
      </span>
    </div>
  );
}
