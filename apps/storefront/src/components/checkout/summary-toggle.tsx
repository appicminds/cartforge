"use client";

import { useState, type ReactNode } from "react";

/**
 * Phones: the order summary folds into a bar at the top of checkout ("Show order
 * summary · total"), so the form isn't pushed down. Always open on large screens.
 */
export function SummaryToggle({
  count,
  total,
  children,
}: {
  count: number;
  total: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="order-summary-body"
        className="flex w-full items-center justify-between gap-3 rounded-[var(--sf-box-radius)] bg-surface px-4 py-3.5 text-left text-sm lg:hidden"
        data-testid="summary-toggle"
      >
        <span className="flex items-center gap-2 font-medium">
          {open ? "Hide" : "Show"} order summary
          <span className="font-normal text-muted">
            ({count} {count === 1 ? "item" : "items"})
          </span>
          <svg
            aria-hidden
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className={`transition-transform ${open ? "rotate-180" : ""}`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
        <span className="text-base font-semibold">{total}</span>
      </button>
      <div id="order-summary-body" className={open ? "mt-2 lg:mt-0" : "hidden lg:block"}>
        {children}
      </div>
    </div>
  );
}
