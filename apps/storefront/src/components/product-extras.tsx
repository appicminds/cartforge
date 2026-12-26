"use client";

import {
  isColorOption,
  type StorefrontOffer,
  type StorefrontProductExtras,
} from "@cartforge/types";
import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { notifyWhenBack } from "@/app/actions/cart";
import { notifyMe } from "@/app/actions/wishlist";
import { useWishlist } from "./wishlist/wishlist";
import { formatMoney } from "@/lib/money";
import { Icon } from "./theme/icons";

/**
 * Product page pieces for the Foundry layout: highlight chips, colour swatches,
 * stock and "Notify me", the offer box, the delivery estimate, WhatsApp and
 * feature tiles. All theme-coloured (accent, surface, line, sale).
 */

// ───────────── Colour swatches ─────────────

const COLOURS: Record<string, string> = {
  ivory: "#ede3d1",
  cream: "#f3ead8",
  offwhite: "#f4f1ea",
  white: "#ffffff",
  black: "#1b1b1f",
  rose: "#c9474e",
  red: "#c0392b",
  maroon: "#7a1e2c",
  burgundy: "#6d1a2a",
  wine: "#722f37",
  pink: "#e8a0b4",
  blush: "#f1c6c0",
  peach: "#f4b393",
  coral: "#f08070",
  orange: "#e67e22",
  rust: "#b7472a",
  mustard: "#d4a017",
  yellow: "#f1c40f",
  gold: "#c9a227",
  beige: "#d9c7a7",
  nude: "#e3c4a8",
  camel: "#c19a6b",
  brown: "#7b4b2a",
  chocolate: "#5a3a22",
  tan: "#c8a27a",
  khaki: "#b9a77b",
  olive: "#6b7a3a",
  sage: "#86a587",
  mint: "#a8d5ba",
  green: "#2e7d4f",
  emerald: "#1e7a52",
  bottlegreen: "#0f5132",
  teal: "#1f7a7a",
  turquoise: "#30b5b0",
  aqua: "#6fd0d3",
  ferozi: "#30b5b0",
  skyblue: "#87bfe6",
  blue: "#2f5fa8",
  royalblue: "#2a4bb0",
  navy: "#26324f",
  indigo: "#3f3d8f",
  purple: "#6b3fa0",
  lilac: "#c3a6d8",
  lavender: "#b9a6e0",
  mauve: "#a7849a",
  plum: "#6e3a5e",
  grey: "#8a8a8a",
  gray: "#8a8a8a",
  charcoal: "#3a3a3d",
  silver: "#c0c0c0",
  multi: "conic-gradient(#c9474e, #d4a017, #86a587, #2f5fa8, #6b3fa0, #c9474e)",
  multicolour: "conic-gradient(#c9474e, #d4a017, #86a587, #2f5fa8, #6b3fa0, #c9474e)",
  multicolor: "conic-gradient(#c9474e, #d4a017, #86a587, #2f5fa8, #6b3fa0, #c9474e)",
};

/** "Sky Blue" → its colour; null when the name isn't recognised. */
export function swatchColour(name: string): string | null {
  const words = name
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const joined = words.join("");
  if (COLOURS[joined]) return COLOURS[joined]!;
  for (let i = words.length - 1; i >= 0; i--) if (COLOURS[words[i]!]) return COLOURS[words[i]!]!;
  return null;
}

/** Colour, Color, Colours, Shade: the same names the admin treats as colour. */
export const isColourOption = (name: string) => isColorOption(name);
export const isSizeOption = (name: string) => /^sizes?$/i.test(name.trim());

// ───────────── Highlights ─────────────

/** Tags with the prefix (stripped), or all tags when the prefix is empty. */
export function highlightTags(tags: string[], prefix: string): string[] {
  const p = prefix.trim().toLowerCase();
  return tags.flatMap((t) => {
    if (!p) return [t];
    return t.toLowerCase().startsWith(p) && t.slice(p.length).trim()
      ? [t.slice(p.length).trim()]
      : [];
  });
}

export function Highlights({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Highlights">
      {items.map((t) => (
        <li key={t} className="rounded bg-surface px-2.5 py-1 text-[13px] font-medium">
          {t}
        </li>
      ))}
    </ul>
  );
}

// ───────────── Stock and "Notify me" ─────────────

export function StockNotice({
  lowLeft,
  lowLabel,
  soldOut,
  notify,
  productId,
}: {
  /** Items left in the chosen variant when it's low; null = don't say. */
  lowLeft: number | null;
  /** "in size S" */
  lowLabel: string;
  /** Sold-out choices shoppers can ask about (current variant first when it's sold out). */
  soldOut: { id: string; label: string }[];
  notify: boolean;
  /** For filling the heart when Notify me also saves it (Wishlist app). */
  productId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [variant, setVariant] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const id = useId();
  const wishlist = useWishlist();
  const [addToList, setAddToList] = useState(true);
  const [marketing, setMarketing] = useState(false);
  const [website, setWebsite] = useState("");
  const canNotify = notify && soldOut.length > 0;
  if (lowLeft === null && !canNotify) return null;
  const chosen = soldOut.find((s) => s.id === variant) ?? soldOut[0];
  // Wishlist app: one tap when signed in, else the email sheet with its options.
  const app = wishlist?.config;
  const oneTap = !!app && wishlist!.signedIn && app.one_tap_notify;
  const send = (email?: string) =>
    start(async () => {
      if (!chosen) return;
      if (!app) {
        const r = await notifyWhenBack(chosen.id, email ?? "");
        setMsg({ ok: r.ok, text: r.message });
        return;
      }
      const r = await notifyMe({
        variant_id: chosen.id,
        email,
        add_to_wishlist: app.notify_add_to_wishlist && addToList,
        marketing: app.notify_consent && marketing,
        website,
      });
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      if (r.result.added_to_wishlist && productId) wishlist!.markSaved(productId);
      setMsg({
        ok: true,
        text: `We'll email you at ${r.result.email_hint} when ${chosen.label} is back.${r.result.added_to_wishlist ? " It's in your wishlist too." : ""}`,
      });
    });
  return (
    <div className="flex flex-col gap-3 text-[13px]" data-testid="stock-notice">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1" aria-live="polite">
        {lowLeft !== null && (
          <span className="font-medium text-sale">
            <span aria-hidden>● </span>
            Only {lowLeft} left{lowLabel ? ` ${lowLabel}` : ""}
          </span>
        )}
        {canNotify && (
          <span className="text-muted">
            {soldOut.map((s) => s.label).join(", ")} sold out —{" "}
            {oneTap ? (
              <button
                type="button"
                className="font-medium text-ink underline underline-offset-4"
                data-testid="notify-one-tap"
                disabled={pending || msg?.ok === true}
                onClick={() => send()}
              >
                {pending ? "Saving…" : `Email me when ${chosen?.label ?? "it"} is back`}
              </button>
            ) : (
              <button
                type="button"
                className="font-medium text-ink underline underline-offset-4"
                aria-expanded={open}
                aria-controls={`${id}-form`}
                onClick={() => setOpen((o) => !o)}
              >
                Notify me when it&apos;s back
              </button>
            )}
          </span>
        )}
      </p>
      {oneTap && msg && (
        <p className={msg.ok ? "text-ink" : "text-error"} role="status" data-testid="notify-result">
          {msg.text}
        </p>
      )}
      {canNotify && open && !oneTap && (
        <form
          id={`${id}-form`}
          className="flex flex-col gap-2 rounded-[var(--sf-box-radius)] border border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            send(email);
          }}
        >
          {soldOut.length > 1 && (
            <label className="flex flex-col gap-1">
              <span>Which one?</span>
              <select
                className="sf-field sf-select"
                value={chosen?.id ?? ""}
                onChange={(e) => setVariant(e.target.value)}
              >
                {soldOut.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label htmlFor={`${id}-email`}>
            We&apos;ll email you once when {chosen?.label ?? "it"} is back.
          </label>
          <div className="flex gap-2">
            <input
              id={`${id}-email`}
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="sf-field min-w-0 flex-1"
            />
            <button type="submit" className="sf-button min-h-0 px-4" disabled={pending}>
              {pending ? "Saving…" : "Notify me"}
            </button>
          </div>
          {app && (
            <>
              {app.notify_add_to_wishlist && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-[var(--sf-accent)]"
                    checked={addToList}
                    onChange={(e) => setAddToList(e.target.checked)}
                  />
                  Also save it to my wishlist
                </label>
              )}
              {app.notify_consent && (
                <label className="flex items-start gap-2 text-muted">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 shrink-0 accent-[var(--sf-accent)]"
                    checked={marketing}
                    onChange={(e) => setMarketing(e.target.checked)}
                  />
                  {app.consent_text}
                </label>
              )}
              {/* Hidden from people; bots fill it. */}
              <input
                type="text"
                name="website"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden
                className="hidden"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
              <Link
                href={`/account/login?next=${encodeURIComponent(typeof location === "undefined" ? "/" : location.pathname)}`}
                className="text-muted underline underline-offset-4"
              >
                Sign in to skip typing your email
              </Link>
            </>
          )}
          {msg && (
            <p
              className={msg.ok ? "text-ink" : "text-error"}
              role="status"
              data-testid="notify-result"
            >
              {msg.text}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

// ───────────── Offer ─────────────

/** "Buy any 2, save an extra Rs. 500", "Buy 2, get 1 free", "Spend Rs. 5,000, save 10%". */
export function describeOffer(o: StorefrontOffer, currency: string, locale?: string): string {
  const value =
    o.value_type === "percent"
      ? `${o.value / 100}%`
      : formatMoney(o.value, currency, locale).replace(/\.00$/, "");
  if (o.kind === "bxgy") {
    const off = o.value_type === "percent" && o.value >= 10_000 ? "free" : `${value} off`;
    return `Buy ${o.min_quantity ?? 1}, get ${o.get_quantity ?? 1} ${off}`;
  }
  if (o.min_quantity && o.min_quantity > 1)
    return `Buy any ${o.min_quantity}, save an extra ${value}`;
  if (o.min_subtotal_minor)
    return `Spend ${formatMoney(o.min_subtotal_minor, currency, locale).replace(/\.00$/, "")}, save ${value}`;
  return o.title || `Save ${value}`;
}

export function OfferBox({
  offer,
  heading,
  text,
  buttonLabel,
  buttonLink,
  onAdd,
  adding,
}: {
  offer: StorefrontOffer;
  heading: string;
  text: string;
  buttonLabel: string;
  buttonLink: string;
  /** Adds the chosen item again (when there's no button link); null = can't buy now. */
  onAdd: (() => void) | null;
  adding: boolean;
}) {
  const button = buttonLabel ? (
    buttonLink ? (
      <Link href={buttonLink} className="sf-offer-button">
        {buttonLabel}
      </Link>
    ) : onAdd ? (
      <button type="button" className="sf-offer-button" onClick={onAdd} disabled={adding}>
        {adding ? "Adding…" : buttonLabel}
      </button>
    ) : null
  ) : null;
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--sf-box-radius)] border-[1.5px] border-dashed border-accent/50 bg-accent/5 px-4 py-3.5"
      data-testid="offer"
      data-offer={offer.id}
    >
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-accent">{heading}</p>
        {text && <p className="text-[13px] text-muted">{text}</p>}
      </div>
      {button}
    </div>
  );
}

// ───────────── Delivery ─────────────

/** Today plus `days`, skipping Sundays when asked. */
export function deliveryDate(days: number, skipSundays: boolean, from = new Date()): Date {
  const d = new Date(from);
  let left = Math.max(1, days);
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (skipSundays && d.getDay() === 0) continue;
    left--;
  }
  return d;
}

const countryName = (code: string, locale?: string) => {
  if (!code) return "";
  try {
    return new Intl.DisplayNames([locale ?? "en", "en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

export function DeliveryBox({
  delivery,
  days,
  skipSundays,
  freeBar,
  inCart,
  currency,
  locale,
}: {
  delivery: NonNullable<StorefrontProductExtras["delivery"]>;
  days: number;
  skipSundays: boolean;
  freeBar: boolean;
  /** What the shopper would have: cart subtotal plus this item. */
  inCart: number;
  currency: string;
  locale?: string;
}) {
  const by = deliveryDate(delivery.max_days ?? delivery.min_days ?? days, skipSundays);
  const date = by.toLocaleDateString(locale ?? "en", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const where = countryName(delivery.country, locale);
  const money = (v: number) => formatMoney(v, currency, locale).replace(/\.00$/, "");
  const free = delivery.free_over_minor;
  const left = free === null ? null : Math.max(0, free - inCart);
  const pct = free ? Math.min(100, Math.round((inCart / free) * 100)) : 0;
  return (
    <div
      className="flex flex-col gap-2.5 rounded-[var(--sf-box-radius)] border border-line px-4 py-3.5"
      data-testid="delivery"
    >
      <p className="flex gap-2.5 text-sm">
        <Icon name="truck" className="mt-px h-5 w-5 shrink-0 text-emerald-700" />
        <span>
          Order today,{" "}
          <strong className="font-semibold" suppressHydrationWarning>
            delivered by {date}
          </strong>
          {where ? ` anywhere in ${where}` : ""}
        </span>
      </p>
      {(delivery.price_minor > 0 || free !== null) && (
        <p className="text-[13px] text-muted">
          {delivery.price_minor === 0 ? (
            "Free delivery"
          ) : (
            <>
              Delivery {money(delivery.price_minor)}
              {free !== null && (
                <>
                  {" · "}
                  <strong className="font-semibold text-ink">
                    Free delivery over {money(free)}
                  </strong>
                  {left! > 0 ? ` — add ${money(left!)} more` : " — you qualify"}
                </>
              )}
            </>
          )}
        </p>
      )}
      {freeBar && free !== null && delivery.price_minor > 0 && (
        <div
          className="h-1.5 overflow-hidden rounded-full bg-surface"
          role="progressbar"
          aria-label="Progress towards free delivery"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div className="h-full rounded-full bg-emerald-700" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

// ───────────── WhatsApp and feature tiles ─────────────

export function WhatsAppLink({
  number,
  label,
  message,
}: {
  number: string;
  label: string;
  message: string;
}) {
  const href = `https://wa.me/${number}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
  return (
    <p className="text-sm">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 py-1.5 font-medium text-[#1f7a43] underline-offset-4 hover:underline"
      >
        <Icon name="whatsapp" className="h-[18px] w-[18px]" />
        {label}
      </a>
    </p>
  );
}

export function FeatureTiles({
  items,
}: {
  items: { icon: string; title: string; text: string }[];
}) {
  return (
    <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" data-testid="features">
      {items.map((f, i) => (
        <li key={i} className="flex gap-2.5 rounded-[var(--sf-box-radius)] border border-line p-3">
          <Icon name={f.icon} className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
          <span className="flex flex-col">
            <span className="text-sm font-semibold">{f.title}</span>
            {f.text && <span className="text-xs text-muted">{f.text}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
