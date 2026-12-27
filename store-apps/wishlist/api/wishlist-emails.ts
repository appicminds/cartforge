import { wishlistEmailDef, type WishlistEmailKind } from "@cartforge/types";
import type { WishlistEmailOverride, WishlistSettings } from "@cartforge/validation";
import { fillWords } from "@cartforge/server-kit/mail/fill-words";
import {
  renderEmail,
  type EmailBrand,
  type EmailContent,
  type EmailItem,
} from "@cartforge/server-kit/mail/layout";

/**
 * The Wishlist app's emails (docs/APPS.md §8), in the store's own branding (never
 * ShopsYard's). Real sends, the Emails tab's preview and test sends all go through the
 * composers below, so the preview is exactly what shoppers get. Words the merchant
 * changed (settings.emails) replace the defaults; words they didn't change read as today.
 */

/** The three emails the Wishlist app sends on its own; back in stock is sent by stock alerts. */
export type WishlistAutoEmail = "price_drop" | "low_stock" | "reminder";

export interface WishlistMailItem {
  title: string;
  /** "M", or null for a product's only variant. */
  variant: string | null;
  /** Today's price, formatted. */
  price: string;
  /** The price when saved, formatted; only on price-drop emails. */
  was?: string;
  /** Units left; only on low-stock emails. */
  left?: number;
  image?: string;
}

export interface WishlistMailData {
  storeName: string;
  firstName: string | null;
  items: WishlistMailItem[];
  /** The tracked button link. */
  link: string;
  unsubscribe: string;
  pixel?: string;
}

export interface Rendered {
  subject: string;
  html: string;
  text: string;
}

type Words = { subject: string; heading: string; body: string; button: string };
type Vars = Record<string, string | undefined>;

/** The merchant's words where they changed them, filled in; else the built-in words. */
function render(
  kind: WishlistEmailKind,
  own: WishlistEmailOverride | undefined,
  builtIn: Words,
  vars: Vars,
  brand: EmailBrand,
  parts: Omit<EmailContent, "brand" | "heading" | "paragraphs" | "button"> & {
    link?: string;
  },
): Rendered {
  const o = own ?? {};
  const pick = (k: keyof Words) => (o[k] !== undefined ? fillWords(o[k]!, vars) : builtIn[k]);
  const body = pick("body")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const { link, ...rest } = parts;
  return {
    subject: (pick("subject").replace(/[\r\n]+/g, " ") || builtIn.subject).slice(0, 200),
    ...renderEmail({
      brand,
      heading: pick("heading") || builtIn.heading,
      paragraphs: body.length ? body : [builtIn.body],
      ...(link && {
        button: { label: pick("button") || wishlistEmailDef(kind).defaults.button, url: link },
      }),
      ...rest,
    }),
  };
}

const named = (i: WishlistMailItem) => (i.variant ? `${i.title} (${i.variant})` : i.title);

/**
 * Price drop, low stock or the reminder. One email can carry several items of the same
 * kind, so a shopper gets one email a day.
 */
export function wishlistEmail(
  kind: WishlistAutoEmail,
  brand: EmailBrand,
  d: WishlistMailData,
  emails?: WishlistSettings["emails"],
): Rendered {
  const first = d.items[0]!;
  const more = d.items.length - 1;
  const hi = d.firstName ? `Hi ${d.firstName}, ` : "";
  const items: EmailItem[] = d.items.map((i) => ({
    title: i.title,
    detail:
      [
        i.variant,
        kind === "price_drop" && i.was ? `Was ${i.was}` : null,
        kind === "low_stock" && i.left ? `Only ${i.left} left` : null,
      ]
        .filter(Boolean)
        .join(" · ") || undefined,
    amount: i.price,
    image: i.image,
  }));
  const andMore = more > 0 ? ` and ${more} more` : "";
  const vars: Vars = {
    first_name: d.firstName ?? "",
    store: d.storeName,
    product: first.title + andMore,
    item: named(first) + andMore,
    variant: first.variant ?? "",
    price: first.price,
    was: first.was ?? "",
    left: first.left === undefined ? "" : String(first.left),
    count: String(d.items.length),
  };
  const copy = {
    price_drop: {
      subject:
        more > 0
          ? `Price drop on ${d.items.length} items you saved`
          : `Price drop: ${first.title} is now ${first.price}`,
      preheader: `Something on your wishlist at ${d.storeName} costs less now.`,
      heading: more > 0 ? "Prices dropped on your wishlist" : "A price dropped on your wishlist",
      body: `${hi}${more > 0 ? "some things" : named(first)} you saved at ${d.storeName} ${more > 0 ? "cost" : "costs"} less now.`,
      button: "See the new price",
    },
    low_stock: {
      subject:
        more > 0
          ? `Selling out: ${d.items.length} items on your wishlist`
          : `Only a few left: ${first.title}`,
      preheader: `Something on your wishlist at ${d.storeName} is nearly gone.`,
      heading: "Almost gone",
      body: `${hi}${more > 0 ? "some things" : named(first)} you saved at ${d.storeName} ${more > 0 ? "are" : "is"} nearly sold out. Order soon if you'd still like ${more > 0 ? "them" : "it"}.`,
      button: "Shop before it's gone",
    },
    reminder: {
      subject: `Still thinking it over? Your wishlist at ${d.storeName}`,
      preheader: "The things you saved are still here.",
      heading: "Your wishlist is waiting",
      body: `${hi}you saved ${more > 0 ? "a few things" : named(first)} at ${d.storeName}. ${more > 0 ? "They're" : "It's"} still available whenever you're ready.`,
      button: "View my wishlist",
    },
  }[kind];
  return render(kind, emails?.[kind], copy, vars, brand, {
    preheader: copy.preheader,
    items,
    link: d.link,
    pixel: d.pixel,
    footer: `You're getting this because you saved ${more > 0 ? "these items" : "this item"} to your wishlist at ${d.storeName}.`,
    footerLink: { label: "Unsubscribe from wishlist emails", url: d.unsubscribe },
  });
}

export interface BackInStockData {
  storeName: string;
  product: string;
  /** "M", or null for a product's only variant. */
  variant: string | null;
  /** Today's price, formatted; "" when unknown. */
  price: string;
  /** The (tracked) product link; no button without one. */
  link?: string;
  pixel?: string;
}

/** "Notify me when it's back": sent once to each waiting shopper (stock alerts). */
export function backInStockEmail(
  brand: EmailBrand,
  d: BackInStockData,
  emails?: WishlistSettings["emails"],
): Rendered {
  const name = d.variant ? `${d.product} — ${d.variant}` : d.product;
  const vars: Vars = {
    store: d.storeName,
    product: d.product,
    variant: d.variant ?? "",
    item: name,
    price: d.price,
  };
  return render(
    "back_in_stock",
    emails?.back_in_stock,
    {
      subject: `Back in stock: ${d.product}`,
      heading: "It's back in stock",
      body: `Good news: ${name} is available again at ${d.storeName}. Stock can be limited, so order soon if you'd like it.`,
      button: "Shop now",
    },
    vars,
    brand,
    {
      preheader: `${name} is available again.`,
      link: d.link,
      pixel: d.pixel,
      footer:
        "You asked us to email you when this item was back. We won't email you about it again.",
    },
  );
}

// ───────────────────────────── Preview ─────────────────────────────

/** A made-up shopper for previews and test sends: never a real shopper's details. */
export const SAMPLE_SHOPPER = "Ayesha";

/**
 * Sample content for the Emails tab's preview and test sends, with the draft words. The
 * product is one of the store's own (or a made-up one); the shopper is always a sample.
 */
export function sampleWishlistEmail(
  kind: WishlistEmailKind,
  brand: EmailBrand,
  emails: WishlistSettings["emails"],
  ctx: {
    storeName: string;
    shop: string;
    product: string;
    variant: string | null;
    price: string;
    was: string;
    left: number;
    image?: string;
  },
): Rendered {
  if (kind === "back_in_stock")
    return backInStockEmail(
      brand,
      {
        storeName: ctx.storeName,
        product: ctx.product,
        variant: ctx.variant,
        price: ctx.price,
        link: ctx.shop,
      },
      emails,
    );
  return wishlistEmail(
    kind,
    brand,
    {
      storeName: ctx.storeName,
      firstName: SAMPLE_SHOPPER,
      items: [
        {
          title: ctx.product,
          variant: ctx.variant,
          price: ctx.price,
          ...(kind === "price_drop" && { was: ctx.was }),
          ...(kind === "low_stock" && { left: ctx.left }),
          ...(ctx.image && { image: ctx.image }),
        },
      ],
      link: ctx.shop,
      unsubscribe: ctx.shop,
    },
    emails,
  );
}
