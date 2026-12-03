"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { VIEWED_KEY, type ViewedProduct } from "../product-view";
import { LG_COLS } from "./shared";

/**
 * "You may also like" (rendered on the server, passed in) and "Recently
 * viewed" (from this shopper's device) as two tabs. Without anything recently
 * viewed, only the first list shows, under a plain heading.
 */
export function RecommendationTabs({
  heading,
  current,
  columns,
  children,
}: {
  heading: string;
  current: string;
  columns: number;
  children: ReactNode;
}) {
  const [viewed, setViewed] = useState<ViewedProduct[]>([]);
  const [tab, setTab] = useState<"related" | "viewed">("related");
  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem(VIEWED_KEY) ?? "[]") as ViewedProduct[];
      setViewed(list.filter((p) => p.handle !== current).slice(0, columns * 2));
    } catch {
      setViewed([]);
    }
  }, [current, columns]);

  const tabs = viewed.length > 0;
  return (
    <>
      {tabs ? (
        <div
          role="tablist"
          aria-label="Product suggestions"
          className="mb-8 flex justify-center gap-6"
        >
          {(
            [
              ["related", heading || "You may also like"],
              ["viewed", "Recently viewed"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`tab-${key}`}
              aria-selected={tab === key}
              aria-controls={`panel-${key}`}
              onClick={() => setTab(key)}
              className={`pb-1 text-xs uppercase tracking-[0.2em] ${tab === key ? "border-b border-current" : "text-muted hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>
      ) : (
        heading && <h2 className="mb-8 text-2xl md:text-3xl">{heading}</h2>
      )}
      <div
        id="panel-related"
        role={tabs ? "tabpanel" : undefined}
        aria-labelledby={tabs ? "tab-related" : undefined}
        hidden={tab !== "related"}
      >
        {children}
      </div>
      {tabs && (
        <div
          id="panel-viewed"
          role="tabpanel"
          aria-labelledby="tab-viewed"
          hidden={tab !== "viewed"}
        >
          <ul
            className={`grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 lg:gap-x-6 ${LG_COLS[Math.min(5, Math.max(2, columns))] ?? LG_COLS[4]}`}
          >
            {viewed.map((p) => (
              <li key={p.handle} className="group relative flex flex-col">
                <div className="sf-card-media relative rounded-[var(--sf-card-radius)]">
                  {p.image && <img src={p.image} alt="" loading="lazy" />}
                  {!p.available && (
                    <span className="absolute left-2 top-2 rounded-full bg-ink px-2.5 py-1 text-xs font-medium text-bg">
                      Sold out
                    </span>
                  )}
                </div>
                <h3 className="mt-3 font-body text-base font-medium leading-snug">
                  <Link
                    href={`/products/${p.handle}`}
                    className="after:absolute after:inset-0 hover:underline"
                  >
                    {p.title}
                  </Link>
                </h3>
                {p.price && <p className="text-[0.95rem]">{p.price}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
