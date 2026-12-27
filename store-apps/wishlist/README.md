# Wishlist & Notify me (`@shopsyard-app/wishlist`)

The Wishlist app (docs/APPS.md §8): hearts on product cards, the shopper's list and shared
lists, Notify me for sold-out variants, and the app's emails (reminders, price drops, the
weekly digest). On the server it runs in its own container (`app-wishlist`) from its own image
(`shopsyard-app-wishlist`), like Popups (plan: "Running apps apart from the main system";
docs/DEPLOY-SERVER.md). The main API passes its routes on to it.

| Folder        | What                                                                                                                | Used by                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `api/`        | The Nest module: admin, storefront and cron controllers, services, emails (`/wishlist/*`, `/storefront/wishlist/*`) | `apps/api` (`AppModule` imports `WishlistModule`)          |
| `storefront/` | Hearts, the header link, the list and share button, the unsubscribe screen                                          | `apps/storefront` (`src/components/wishlist/wishlist.tsx`) |

Imports: `@shopsyard-app/wishlist/api`, `@shopsyard-app/wishlist/storefront`.

## How it plugs in

- **API.** `api/` is compiled with `tsc` to CommonJS in `dist/`, like Popups. It uses the
  shared server parts in `@cartforge/server-kit` and never imports `apps/api`. The
  main-system services it needs come by injection token from `@cartforge/server-kit/host`:
  `STOREFRONT_STORES`, `STOREFRONT_LINKS`, `CUSTOMER_SESSIONS`, `STOREFRONT_CATALOG` (markets
  and product cards) and `STOCK_ALERTS` (back-in-stock requests), provided by `apps/api` in
  `src/extensions/app-host.module.ts`.
- **Stock alerts stay in the main system** (`apps/api/src/inventory/stock-alerts.service.ts`):
  inventory sends the back-in-stock emails, with or without the app. It uses the app's
  email and stock helpers (`backInStockEmail`, `variantLabel`, `variantStock`, plain
  functions exported from `api/`) and logs to the app's `wishlist_emails` table when the
  app is installed (same database, so this works while Wishlist runs apart; before Wishlist
  gets its own database schema, that write has to go through the app).
- **Timed jobs stay in the main API**: `WishlistDataModule` (`api/wishlist-data.module.ts`)
  holds the services, the clean-up after an uninstall and the scheduler's endpoint
  (`/internal/cron/wishlist`). The main API loads it even when Wishlist runs apart, so they
  run once.
- **Storefront.** The components are TypeScript source (`transpilePackages`, `@source` in
  `globals.css`). They don't call the API: `apps/storefront` passes in its server actions
  (`setSaved`, `shareWishlist`, `unsubscribeWishlist`; types in `storefront/types.ts`).
- **Admin.** The admin screens (`apps/admin/src/components/apps/wishlist/`) are still in the
  admin app, like Popups': they are built on the admin's session, API client and the shared
  app dashboard parts.
