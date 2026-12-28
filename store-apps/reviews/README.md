# Reviews (`@shopsyard-app/reviews`)

The Reviews app (docs/APPS.md §3): reviews and ratings, review requests and their emails,
photos and videos, questions, highlights, widgets, CSV import and export, and the Google
Shopping feed. On the server it runs in its own container (`app-reviews`) from its own image
(`shopsyard-app-reviews`), like Popups and Wishlist (plan: "Running apps apart from the main
system"; docs/DEPLOY-SERVER.md). The main API passes its routes on to it.

| Folder | What                                                                                     | Used by                                          |
| ------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `api/` | The Nest module: admin, storefront and cron controllers, services, emails (`/reviews/*`) | `apps/api` (`AppModule` imports `ReviewsModule`) |

Import: `@shopsyard-app/reviews/api`.

## How it plugs in

- **API.** `api/` is compiled with `tsc` to CommonJS in `dist/`. It uses the shared server
  parts in `@cartforge/server-kit` and never imports `apps/api`. The main-system services it
  needs come by injection token from `@cartforge/server-kit/host`: `STOREFRONT_STORES`,
  `STOREFRONT_LINKS`, `CUSTOMER_SESSIONS`, `MEDIA_UPLOADS` (photos and videos through the
  storage driver) and `APP_IMPORTS` (its CSV import kind), provided by `apps/api` in
  `src/extensions/app-host.module.ts`.
- **Routes.** Its storefront routes sit next to the main system's
  (`/storefront/products/:handle/reviews` beside `/storefront/products/:handle`), so they are
  read route by route from its controllers (`appRoutePrefixes` in
  `apps/api/src/app-split/store-app-modules.ts`), not as one prefix. Caddy sends them to the
  API, which passes them on.
- **The main API keeps `ReviewsDataModule`** (`api/reviews-data.module.ts`): the scheduler's
  endpoint (`/internal/cron/reviews`: review requests, reminders, the weekly summary, the photo
  clean-up), the CSV import kind (imports run in the main API), the theme blocks added on first
  install and the clean-up 30 days after an uninstall. They run once, there.
- **Screens.** The admin screens (`apps/admin/src/components/apps/reviews/`) and the
  storefront's review sections (`apps/storefront/src/components/reviews/`) are still in those
  apps: they are built on the theme engine and the shared dashboard parts.
