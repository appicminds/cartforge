import { renderEmail, type EmailBrand, type EmailItem } from "../mail/layout";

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

const named = (i: WishlistMailItem) => (i.variant ? `${i.title} (${i.variant})` : i.title);

/**
 * The store's email about saved items, in its own branding (never ShopsYard's). One
 * email can carry several items of the same kind, so a shopper gets one email a day.
 */
export function wishlistEmail(
  kind: WishlistAutoEmail,
  brand: EmailBrand,
  d: WishlistMailData,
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
  return {
    subject: copy.subject.slice(0, 200),
    ...renderEmail({
      brand,
      preheader: copy.preheader,
      heading: copy.heading,
      paragraphs: [copy.body],
      items,
      button: { label: copy.button, url: d.link },
      pixel: d.pixel,
      footer: `You're getting this because you saved ${more > 0 ? "these items" : "this item"} to your wishlist at ${d.storeName}.`,
      footerLink: { label: "Unsubscribe from wishlist emails", url: d.unsubscribe },
    }),
  };
}
