import { z } from "zod";
import { popupsDashboardQuerySchema } from "./popups.js";

/** Wishlist and Back in stock (docs/APPS.md §8). */

/** Dashboard period: the same rules as every app's dashboard. */
export const wishlistDashboardQuerySchema = popupsDashboardQuerySchema;
export type WishlistDashboardQuery = z.infer<typeof wishlistDashboardQuerySchema>;

export const wishlistWantedQuerySchema = z
  .object({
    filter: z.enum(["all", "sold_out", "low"]).default("all"),
    q: z.string().trim().max(100).optional(),
  })
  .strict();
export type WishlistWantedQuery = z.infer<typeof wishlistWantedQuerySchema>;

export const wishlistRequestsQuerySchema = z
  .object({
    status: z.enum(["all", "waiting", "sent"]).default("all"),
    q: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    page_size: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
export type WishlistRequestsQuery = z.infer<typeof wishlistRequestsQuerySchema>;

/**
 * Who the shopper is on the storefront: a signed-in customer (X-Customer-Token) or a
 * guest's browser key (X-Wishlist-Key: random, made by the storefront, kept in a cookie).
 */
export const wishlistGuestKeySchema = z.string().regex(/^[A-Za-z0-9_-]{24,64}$/);

export const storefrontWishlistAddSchema = z
  .object({
    product_id: z.string().uuid(),
    variant_id: z.string().uuid().optional(),
  })
  .strict();
export type StorefrontWishlistAddInput = z.infer<typeof storefrontWishlistAddSchema>;

/** Notify me on a sold-out size. Signed-in shoppers send no email: their account's is used. */
export const storefrontNotifySchema = z
  .object({
    variant_id: z.string().uuid(),
    email: z.string().trim().toLowerCase().email("Enter a valid email address").max(254).optional(),
    add_to_wishlist: z.boolean().default(false),
    /** The guest ticked "Send me news and offers too" (only when the store asks). */
    marketing: z.boolean().default(false),
    /** Hidden field only bots fill. */
    website: z.string().max(200).default(""),
  })
  .strict();
export type StorefrontNotifyInput = z.infer<typeof storefrontNotifySchema>;

/** The id in a Wishlist email's links (open pixel, button, unsubscribe). */
export const wishlistEmailTokenSchema = z.string().regex(/^[a-f0-9]{32}$/);

/** The storefront reports an open or a click of a Wishlist email. */
export const storefrontWishlistEmailEventSchema = z
  .object({
    token: wishlistEmailTokenSchema,
    kind: z.enum(["open", "click"]),
  })
  .strict();
export type StorefrontWishlistEmailEventInput = z.infer<typeof storefrontWishlistEmailEventSchema>;
