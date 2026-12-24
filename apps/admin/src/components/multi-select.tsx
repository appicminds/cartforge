"use client";

import { type ReactNode, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { cn } from "@cartforge/ui";

export interface MultiSelectOption {
  id: string;
  label: string;
  /** Small grey text after the label, like "Off". */
  hint?: string;
}

/**
 * Searchable multi-select: picked items show as removable chips in the box, and typing
 * filters a list under it. Picked order is kept (first picked comes first). With `max`,
 * nothing more can be picked once it's full. Keyboard: arrows move, Enter picks or unpicks,
 * Backspace on an empty search removes the last chip, Escape closes the list.
 */
export function MultiSelect({
  label,
  options,
  value,
  onChange,
  max,
  disabled,
  placeholder = "Search…",
  emptyText = "Nothing found.",
  renderChip,
  testId,
}: {
  label: string;
  options: MultiSelectOption[];
  value: string[];
  onChange: (ids: string[]) => void;
  max?: number;
  disabled?: boolean;
  placeholder?: string;
  emptyText?: string;
  /** Custom chip content (e.g. a label preview); the remove button is added around it. */
  renderChip?: (o: MultiSelectOption) => ReactNode;
  testId?: string;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
  const full = max !== undefined && value.length >= max;
  const needle = q.trim().toLowerCase();
  const visible = options.filter((o) => !needle || o.label.toLowerCase().includes(needle));
  const current = visible[Math.min(active, visible.length - 1)];

  const toggle = (o: MultiSelectOption) => {
    if (value.includes(o.id)) onChange(value.filter((v) => v !== o.id));
    else if (!full) onChange([...value, o.id]);
    else return;
    setQ("");
    setActive(0);
    inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      if (!visible.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (Math.min(a, visible.length - 1) + step + visible.length) % visible.length);
    } else if (e.key === "Enter") {
      if (open && current) {
        e.preventDefault();
        toggle(current);
      }
    } else if (e.key === "Escape") {
      if (open) {
        // Keep a surrounding dialog open: close only the list.
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    } else if (e.key === "Backspace" && !q && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div
      className="flex flex-col gap-1"
      data-testid={testId}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <div
        className={cn(
          "flex min-h-8 flex-wrap items-center gap-1 rounded-lg border border-border-strong bg-surface px-1.5 py-1",
          "focus-within:border-focus focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-focus/30",
          disabled && "cursor-not-allowed bg-surface-sunken opacity-70",
        )}
        onMouseDown={(e) => {
          if (disabled || e.target === inputRef.current) return;
          if ((e.target as HTMLElement).closest("button")) return;
          e.preventDefault();
          inputRef.current?.focus();
          setOpen(true);
        }}
      >
        {value.map((v) => {
          const o = byId.get(v) ?? { id: v, label: "…" };
          return (
            <span
              key={v}
              data-chip={o.label}
              className={cn(
                "inline-flex max-w-full items-center gap-1 rounded-md text-xs",
                !renderChip && "bg-surface-sunken px-2 py-0.5",
              )}
            >
              {renderChip ? renderChip(o) : <span className="truncate">{o.label}</span>}
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Remove ${o.label}`}
                  onClick={() => onChange(value.filter((x) => x !== v))}
                  className="rounded p-0.5 text-fg-muted hover:bg-surface-sunken hover:text-fg"
                >
                  <X aria-hidden className="size-3" />
                </button>
              )}
            </span>
          );
        })}
        <input
          ref={inputRef}
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && current ? `${id}-${current.id}` : undefined}
          disabled={disabled}
          value={q}
          placeholder={full ? `Up to ${max}` : value.length ? "" : placeholder}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="h-6 min-w-[6rem] flex-1 bg-transparent px-1.5 text-sm text-fg outline-none placeholder:text-fg-subtle disabled:cursor-not-allowed"
        />
        <ChevronDown aria-hidden className="mr-1 size-4 shrink-0 text-fg-subtle" />
      </div>
      {open && !disabled && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          aria-multiselectable
          className="max-h-56 overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-sm"
        >
          {visible.length === 0 ? (
            <li className="px-2 py-1.5 text-sm text-fg-muted">{emptyText}</li>
          ) : (
            visible.map((o) => {
              const selected = value.includes(o.id);
              const blocked = !selected && full;
              return (
                <li
                  key={o.id}
                  id={`${id}-${o.id}`}
                  role="option"
                  aria-selected={selected}
                  aria-disabled={blocked || undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(visible.indexOf(o))}
                  onClick={() => toggle(o)}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm",
                    o === current && "bg-surface-sunken",
                    blocked && "cursor-not-allowed opacity-50",
                  )}
                >
                  <Check
                    aria-hidden
                    className={cn("size-4 shrink-0 text-primary", !selected && "invisible")}
                  />
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {o.hint && <span className="text-xs text-fg-subtle">{o.hint}</span>}
                </li>
              );
            })
          )}
        </ul>
      )}
      {open && !disabled && full && (
        <p className="text-xs text-fg-muted">{max} picked: remove one to pick another.</p>
      )}
    </div>
  );
}
