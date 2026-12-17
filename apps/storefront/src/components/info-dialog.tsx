"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A panel over the page for short explanations (price match, size guide):
 * a bottom sheet on phones, a centred dialog on larger screens. Closes on
 * Escape, the backdrop or the close button.
 */
export function InfoDialog({
  title,
  onClose,
  children,
  wide = false,
  testId,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  testId?: string;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  // Kept in a ref: a new onClose each render must not re-run the open/close effect.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const back = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    document.addEventListener("keydown", onKey);
    panel.current?.focus();
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
      back?.focus?.();
    };
  }, []);
  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center md:items-center"
      data-testid={testId}
    >
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/40"
      />
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className={`relative max-h-[85vh] w-full overflow-y-auto rounded-t-2xl bg-bg p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-left text-ink shadow-xl outline-none md:rounded-2xl ${wide ? "md:max-w-2xl" : "md:max-w-md"}`}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id={`${id}-title`} className="text-2xl leading-tight">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 -mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-surface"
          >
            <svg
              aria-hidden
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
            <span className="sr-only">Close</span>
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** A size chart from plain text: one row per line, cells split by "|"; the first row is the header. */
export function parseChart(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split("|").map((c) => c.trim()))
    .slice(0, 40);
}

export function SizeChart({ text }: { text: string }) {
  const rows = parseChart(text);
  if (!rows.length) return null;
  const [head, ...body] = rows;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm [font-variant-numeric:lining-nums_tabular-nums]">
        <thead>
          <tr className="border-b border-line">
            {head!.map((c, i) => (
              <th
                key={i}
                scope="col"
                className="whitespace-nowrap px-3 py-2.5 text-xs font-medium uppercase tracking-[0.12em] text-muted first:pl-0"
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, i) => (
            <tr key={i} className="border-b border-line last:border-0">
              {head!.map((_, j) => {
                const Cell = j === 0 ? "th" : "td";
                return (
                  <Cell
                    key={j}
                    scope={j === 0 ? "row" : undefined}
                    className={`whitespace-nowrap px-3 py-2.5 first:pl-0 ${j === 0 ? "font-medium" : ""}`}
                  >
                    {r[j] ?? ""}
                  </Cell>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
