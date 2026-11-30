"use client";

import { useRef } from "react";

/** GET form: works without JS (Apply button), auto-submits with JS. */
export function SortForm({
  value,
  options,
  hidden,
  compact = false,
}: {
  value: string;
  options: { value: string; label: string }[];
  hidden?: Record<string, string>;
  /** A small, borderless control (centered listing layout). */
  compact?: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} method="get" className="flex items-center gap-2">
      {Object.entries(hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label htmlFor="sort" className={compact ? "text-xs" : "text-sm text-muted"}>
        Sort by
      </label>
      <select
        id="sort"
        name="sort"
        defaultValue={value}
        className={
          compact
            ? "cursor-pointer bg-transparent pr-1 text-xs underline-offset-4 [field-sizing:content] hover:underline"
            : "sf-field sf-select text-sm"
        }
        onChange={() => form.current?.requestSubmit()}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="sf-button" data-variant="outline">
          Apply
        </button>
      </noscript>
    </form>
  );
}
