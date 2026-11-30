"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Merchant HTML shown as two lines with a "Read more" toggle. The button only
 * appears when the text is actually longer; without JavaScript the full text
 * shows.
 */
export function ReadMore({ html, className = "" }: { html: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className={className}>
      <div
        ref={box}
        id="collection-description"
        className={`sf-prose [&_p]:my-0 ${open ? "" : "line-clamp-2"}`}
        // Sanitized by the API against an allow-list when saved.
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {(long || open) && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls="collection-description"
          onClick={() => setOpen((v) => !v)}
          className="sf-link mt-2 text-sm"
        >
          {open ? "Read less" : "Read more"}
        </button>
      )}
    </div>
  );
}
