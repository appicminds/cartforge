"use client";

import Image from "next/image";
import { useState } from "react";

const TABS: {
  key: string;
  label: string;
  path: string;
  shot: { src: string; width: number; height: number };
  alt: string;
}[] = [
  {
    key: "builder",
    label: "Store builder",
    path: "store-builder",
    shot: { src: "/site/shots/editor.webp", width: 2400, height: 1350 },
    alt: "The ShopsYard theme editor: the section list on the left and a live preview of the Noor Studio home page.",
  },
  {
    key: "products",
    label: "Products",
    path: "products",
    shot: { src: "/site/shots/products.webp", width: 2000, height: 1250 },
    alt: "The products list in the ShopsYard admin, with stock and status for each product.",
  },
  {
    key: "orders",
    label: "Orders",
    path: "orders",
    shot: { src: "/site/shots/orders.webp", width: 2000, height: 1250 },
    alt: "The orders list in the ShopsYard admin, with payment and fulfillment status.",
  },
  {
    key: "markets",
    label: "Markets",
    path: "settings/markets",
    shot: { src: "/site/shots/markets.webp", width: 2000, height: 1250 },
    alt: "Markets settings: each market with its own currency and countries.",
  },
];

/** The browser frame from "Section — The ShopsYard Admin", with working tabs. */
export function AdminTour() {
  const [active, setActive] = useState(0);
  const tab = TABS[active]!;
  return (
    <div className="flex w-full flex-col items-center gap-12">
      <div
        role="tablist"
        aria-label="Admin areas"
        className="flex max-w-full gap-2.5 overflow-x-auto rounded-full border border-line-dark bg-ink-2 p-1.5"
      >
        {TABS.map((t, i) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            id={`admin-tab-${t.key}`}
            aria-selected={i === active}
            aria-controls="admin-panel"
            onClick={() => setActive(i)}
            className={`shrink-0 rounded-full px-5 py-2.5 text-[15px] font-semibold leading-5 transition-colors ${
              i === active ? "bg-paper text-fg" : "text-fg-inverse-muted hover:text-fg-inverse"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div
        id="admin-panel"
        role="tabpanel"
        aria-labelledby={`admin-tab-${tab.key}`}
        className="w-full overflow-hidden rounded-[var(--radius-lg)] border border-line-dark bg-ink-2 shadow-[var(--shadow-float)]"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-[18px] py-3">
          <span aria-hidden className="flex w-11 gap-1.5">
            <span className="size-2.5 rounded-full bg-[#ff5f57]" />
            <span className="size-2.5 rounded-full bg-[#febc2e]" />
            <span className="size-2.5 rounded-full bg-[#28c840]" />
          </span>
          <span className="truncate rounded-full bg-white/[0.06] px-4 py-1 text-xs font-medium leading-4 text-fg-inverse-muted">
            admin.shopsyard.com/{tab.path}
          </span>
          <span aria-hidden className="w-11" />
        </div>
        <Image
          key={tab.key}
          src={tab.shot.src}
          width={tab.shot.width}
          height={tab.shot.height}
          alt={tab.alt}
          sizes="(min-width: 1280px) 1240px, 100vw"
          className="block h-auto w-full bg-paper"
        />
      </div>
    </div>
  );
}
