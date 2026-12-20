"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { Floating, cn } from "@cartforge/ui";

/** A small colour dot (a colour or a CSS gradient). */
export function Swatch({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-3 shrink-0 rounded-full border border-black/15", className)}
      style={{ background: color }}
    />
  );
}

/** The dot of a colour value that has no colour yet. */
export function EmptySwatch() {
  return (
    <span
      aria-hidden
      className="inline-block size-3 shrink-0 rounded-full border border-dashed border-fg-subtle"
    />
  );
}

/**
 * Values as removable chips. Enter, comma or Tab adds; Backspace on empty removes the last.
 * With `suggestions`, a list opens while typing (arrows to move, Enter to pick); anything
 * else typed is still added as is.
 */
export function TagInput({
  label,
  values,
  onChange,
  suggestions,
  swatch,
  placeholder,
}: {
  label: string;
  values: string[];
  onChange: (v: string[]) => void;
  suggestions?: string[];
  /** A colour for a value, shown on its chip and in the list. */
  swatch?: (value: string) => string | undefined;
  placeholder?: string;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const has = (v: string) => values.some((x) => x.toLowerCase() === v.toLowerCase());

  const q = text.trim().toLowerCase();
  const matches = (suggestions ?? [])
    .filter((s, i, all) => all.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i)
    .filter((s) => !has(s) && (!q || s.toLowerCase().includes(q)))
    .sort((a, b) => Number(b.toLowerCase().startsWith(q)) - Number(a.toLowerCase().startsWith(q)))
    .slice(0, 8);
  const showList = open && matches.length > 0;

  /** Adds typed or picked values. A pick keeps the list open for the next; typing closes it. */
  const add = (raw: string, picked = false) => {
    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const next = [...values];
    for (const p of parts)
      if (!next.some((v) => v.toLowerCase() === p.toLowerCase())) next.push(p.slice(0, 80));
    onChange(next);
    setText("");
    setActive(-1);
    if (!picked) setOpen(false);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (showList && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const n = matches.length;
      setActive((a) => (e.key === "ArrowDown" ? (a + 1 >= n ? 0 : a + 1) : a <= 0 ? n - 1 : a - 1));
      return;
    }
    if (e.key === "Escape" && showList) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      return;
    }
    if (e.key === "Enter" && showList && active >= 0 && active < matches.length) {
      e.preventDefault();
      add(matches[active]!, true);
      return;
    }
    if ((e.key === "Enter" || e.key === "," || (e.key === "Tab" && text.trim())) && text.trim()) {
      e.preventDefault();
      add(text);
    } else if (e.key === "Backspace" && !text && values.length) {
      onChange(values.slice(0, -1));
    }
  };
  return (
    <div className="relative flex flex-col gap-1">
      <label htmlFor={id} className="text-sm text-fg">
        {label}
      </label>
      <div
        ref={boxRef}
        className="flex min-h-8 flex-wrap items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-2 py-1 focus-within:border-focus focus-within:outline-2 focus-within:outline-focus/30"
        onClick={() => inputRef.current?.focus()}
      >
        {values.map((v) => {
          const c = swatch?.(v);
          return (
            <span
              key={v}
              className="inline-flex items-center gap-1 rounded-md bg-surface-sunken px-2 py-0.5 text-xs"
            >
              {c && <Swatch color={c} />}
              {v}
              <button
                type="button"
                aria-label={`Remove ${v}`}
                onClick={(e) => {
                  e.stopPropagation(); // don't focus the input and open the list
                  onChange(values.filter((x) => x !== v));
                }}
                className="rounded text-fg-muted hover:text-fg"
              >
                <X aria-hidden className="size-3" />
              </button>
            </span>
          );
        })}
        <input
          ref={inputRef}
          id={id}
          value={text}
          role={suggestions ? "combobox" : undefined}
          aria-expanded={suggestions ? showList : undefined}
          aria-controls={suggestions ? listId : undefined}
          aria-autocomplete={suggestions ? "list" : undefined}
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          onChange={(e) => {
            setActive(-1);
            if (e.target.value.includes(",")) add(e.target.value);
            else {
              setText(e.target.value);
              setOpen(true);
            }
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          onBlur={() => {
            setOpen(false);
            if (text.trim()) add(text);
          }}
          placeholder={
            values.length
              ? ""
              : (placeholder ??
                (suggestions?.length ? "Type or pick a value" : "Type a value and press Enter"))
          }
          className="min-w-24 flex-1 bg-transparent py-0.5 text-sm outline-none"
        />
      </div>
      <Floating anchor={boxRef} open={showList} maxHeight={256}>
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
                  e.preventDefault(); // keep focus in the input
                  add(s, true);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${i === active ? "bg-surface-sunken" : ""}`}
              >
                {c && <Swatch color={c} />}
                {s}
              </li>
            );
          })}
        </ul>
      </Floating>
    </div>
  );
}
