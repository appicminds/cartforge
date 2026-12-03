"use client";

import type { StorefrontProductExtras } from "@cartforge/types";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatMoney } from "@/lib/money";
import { Icon } from "../theme/icons";

/** Spec chips: "Stitched", "Cotton cambric"… */
export function Highlights({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Highlights">
      {items.map((h) => (
        <li key={h} className="rounded bg-surface px-2.5 py-1 text-[13px] font-medium">
          {h}
        </li>
      ))}
    </ul>
  );
}

/** "You save Rs. 3,300 (55%)" */
export function Savings({
  price,
  compare,
  currency,
  locale,
}: {
  price: number;
  compare: number;
  currency: string;
  locale?: string;
}) {
  const saved = compare - price;
  const pct = Math.round((saved / compare) * 100);
  return (
    <span className="rounded bg-emerald-50 px-2.5 py-0.5 text-[13px] font-semibold text-emerald-800">
      You save {formatMoney(saved, currency, locale)}
      {pct > 0 ? ` (${pct}%)` : ""}
    </span>
  );
}

/** "312 people have ordered this" — real orders only, hidden below the merchant's minimum. */
export function SocialProof({
  count,
  min,
  noun,
}: {
  count: number | null;
  min: number;
  noun: string;
}) {
  if (count === null || count < min) return null;
  return (
    <p className="flex items-center gap-3 rounded-[10px] bg-surface px-3.5 py-3 text-sm">
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-bg text-accent"
      >
        <Icon name="heart" className="h-4 w-4" />
      </span>
      <span>
        <strong className="font-semibold">{count.toLocaleString()}</strong> {noun || "people"} have
        ordered this
      </span>
    </p>
  );
}

/** "Buy any 2, save Rs. 500" with a button that sets the quantity to the minimum. */
export function BundleOffer({
  bundle,
  currency,
  locale,
  button,
  note,
  onAdd,
}: {
  bundle: NonNullable<StorefrontProductExtras["bundle"]>;
  currency: string;
  locale?: string;
  button: string;
  note: string;
  onAdd: () => void;
}) {
  const saving =
    bundle.value_type === "percent"
      ? `${(bundle.value / 100).toLocaleString(locale, { maximumFractionDigits: 1 })}%`
      : formatMoney(bundle.value, currency, locale);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border-[1.5px] border-dashed border-accent/40 bg-accent/[0.04] px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-accent">
          Buy any {bundle.min_quantity}, save an extra {saving}
        </p>
        {note && <p className="text-[13px] text-muted">{note}</p>}
      </div>
      {button && (
        <button
          type="button"
          onClick={onAdd}
          className="h-10 rounded-[var(--sf-radius)] border-[1.5px] border-accent bg-bg px-4 text-sm font-semibold text-accent hover:bg-accent hover:text-on-accent"
        >
          {button}
        </button>
      )}
    </div>
  );
}

const day = (from: Date, add: number, locale?: string) => {
  const d = new Date(from);
  d.setDate(d.getDate() + add);
  return d.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
};

/**
 * "Order today, delivered by Tue, 2 Dec", the delivery fee, and how far the cart is from
 * free delivery (with a progress bar).
 */
export function DeliveryEstimate({
  delivery,
  currency,
  locale,
  where,
  cartSubtotal,
  adding,
}: {
  delivery: NonNullable<StorefrontProductExtras["delivery"]>;
  currency: string;
  locale?: string;
  where: string;
  /** What's already in the shopper's cart (store currency), null when unknown. */
  cartSubtotal: number | null;
  /** This item's price × quantity, counted towards free delivery. */
  adding: number;
}) {
  // Dates depend on "today": render them after hydration so server and client agree.
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => setToday(new Date()), []);
  const money = (m: number) => formatMoney(m, currency, locale);
  const free = delivery.free_over_minor;
  const total = (cartSubtotal ?? 0) + adding;
  const missing = free !== null ? Math.max(0, free - total) : null;
  const max = delivery.max_days ?? delivery.min_days;
  return (
    <div className="flex flex-col gap-2.5 rounded-[10px] border border-line px-4 py-3.5 text-sm">
      {max !== null && (
        <p className="flex items-start gap-2.5">
          <Icon name="truck" className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
          <span>
            Order today,{" "}
            <strong className="font-semibold">
              delivered by {today ? day(today, max, locale) : "…"}
            </strong>
            {where ? ` ${where}` : ""}
          </span>
        </p>
      )}
      <p className="text-[13px] text-muted">
        Delivery {delivery.price_minor === 0 ? "free" : money(delivery.price_minor)}
        {free !== null && (
          <>
            {" · "}
            <strong className="font-semibold text-ink">Free delivery over {money(free)}</strong>
            {missing !== null && missing > 0
              ? ` — add ${money(missing)} more`
              : " — this order qualifies"}
          </>
        )}
      </p>
      {free !== null && free > 0 && (
        <div
          role="progressbar"
          aria-label="Towards free delivery"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(100, Math.round((total / free) * 100))}
          className="h-1.5 overflow-hidden rounded-full bg-surface"
        >
          <div
            className="h-full rounded-full bg-emerald-700 transition-[width]"
            style={{ width: `${Math.min(100, (total / free) * 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}

/** "Questions? Chat with us on WhatsApp" with the product named in the message. */
export function WhatsAppHelp({
  number,
  text,
  title,
}: {
  number: string;
  text: string;
  title: string;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => setUrl(window.location.href.split("?")[0]!), []);
  const digits = number.replace(/\D/g, "");
  if (!digits) return null;
  const msg = encodeURIComponent(`Hi! I have a question about ${title}${url ? ` (${url})` : ""}`);
  return (
    <a
      href={`https://wa.me/${digits}?text=${msg}`}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center justify-center gap-2 py-1.5 text-sm font-medium text-emerald-700 hover:underline"
    >
      <svg aria-hidden viewBox="0 0 24 24" className="size-[18px] fill-current">
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2m0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2m4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3" />
      </svg>
      {text}
    </a>
  );
}

/** 2×2 grid of reassurances: icon, title, note. */
export function TrustBadges({ settings }: { settings: Record<string, unknown> }) {
  const s = (k: string) => (typeof settings[k] === "string" ? (settings[k] as string) : "");
  const items = [1, 2, 3, 4]
    .map((n) => ({ icon: s(`icon_${n}`), title: s(`title_${n}`), text: s(`text_${n}`) }))
    .filter((b) => b.title);
  if (!items.length) return null;
  return (
    <ul className="grid gap-2.5 sm:grid-cols-2">
      {items.map((b) => (
        <li key={b.title} className="flex gap-2.5 rounded-[8px] border border-line p-3">
          <Icon name={b.icon} className="h-5 w-5 shrink-0 text-ink" />
          <span>
            <span className="block text-sm font-semibold">{b.title}</span>
            {b.text && <span className="block text-xs text-muted">{b.text}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A collapsible tab with a +/− marker (product details, fabric & care, delivery…). */
export function Tab({
  heading,
  icon,
  open = false,
  first = false,
  children,
}: {
  heading: string;
  icon?: string;
  open?: boolean;
  /** Draw the top rule (the first tab in a run). */
  first?: boolean;
  children: ReactNode;
}) {
  return (
    <details
      className={`group border-b border-line ${first ? "border-t" : ""}`}
      open={open || undefined}
    >
      <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          {icon && icon !== "none" && <Icon name={icon} className="h-5 w-5" />}
          {heading}
        </span>
        <span aria-hidden className="text-xl font-normal leading-none">
          <span className="group-open:hidden">+</span>
          <span className="hidden group-open:inline">−</span>
        </span>
      </summary>
      <div className="sf-prose pb-4 text-sm">{children}</div>
    </details>
  );
}

/** "Size guide" link that opens the merchant's size guide page in a dialog. */
export function SizeGuide({ title, html }: { title: string; html: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        className="shrink-0 whitespace-nowrap text-sm font-medium underline underline-offset-2"
        onClick={() => ref.current?.showModal()}
      >
        Size guide
      </button>
      <dialog
        ref={ref}
        aria-label={title}
        className="m-auto w-[min(40rem,calc(100vw-2rem))] rounded-[var(--sf-card-radius)] bg-bg p-0 text-ink backdrop:bg-black/40"
        onClick={(e) => e.target === ref.current && ref.current?.close()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-lg">{title}</h2>
          <button
            type="button"
            aria-label="Close size guide"
            className="text-2xl leading-none"
            onClick={() => ref.current?.close()}
          >
            ×
          </button>
        </div>
        <div
          className="sf-prose max-h-[70vh] overflow-auto px-5 py-4"
          // Sanitized by the API when the page is saved.
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </dialog>
    </>
  );
}
