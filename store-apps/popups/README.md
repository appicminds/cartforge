# Popups (`@shopsyard-app/popups`)

The Popups app (docs/APPS.md §7): signup forms on the storefront, their subscribers and
welcome codes. It lives in its own folder so that it can later run in its own container
from its own image (plan: "Running apps apart from the main system"). On the server its API
part already runs in its own container, `app-popups` (see "Running apart" below); the
admin and storefront parts are still built into the main apps.

| Folder        | What                                                                                                      | Used by                                         |
| ------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `api/`        | The Nest module: admin and storefront controllers, services, emails (`/popups/*`, `/storefront/popups/*`) | `apps/api` (`AppModule` imports `PopupsModule`) |
| `admin/`      | Admin parts that need nothing from the admin app (`LayoutThumb`)                                          | `apps/admin`                                    |
| `storefront/` | The forms shoppers see, and the confirm-email screen                                                      | `apps/storefront` (`src/components/popups.tsx`) |

Imports: `@shopsyard-app/popups/api`, `@shopsyard-app/popups/admin`,
`@shopsyard-app/popups/storefront`.

## How it plugs in

- **API.** `api/` is compiled with `tsc` to CommonJS in `dist/` (decorator metadata on),
  like `@cartforge/server-kit`; turbo builds it before `apps/api`. It uses the shared server
  parts in `@cartforge/server-kit` and never imports `apps/api`. The few main-system
  services it needs come by injection token from `@cartforge/server-kit/host`
  (`STOREFRONT_STORES`, `STOREFRONT_LINKS`, `CUSTOMER_SESSIONS`), which `apps/api` provides
  in `src/extensions/app-host.module.ts`.
- **Storefront.** The components are shipped as TypeScript source (`transpilePackages` in
  `apps/storefront/next.config.ts`; Tailwind reads them through `@source` in its
  `globals.css`). They don't call the API themselves: `apps/storefront` passes in its server
  actions (`src/app/actions/popups.ts`, typed by `PopupsActions` and `ConfirmSignup`).
- **Admin.** Same as the storefront (`transpilePackages`, `@source`). The admin screens
  (`apps/admin/src/components/apps/popups/`) and their data hooks (`src/lib/popups.ts`) are
  still in the admin app: they are built on the admin's session, API client, media
  library, theme preview and the shared app dashboard parts.
- **Running apart (server).** The API image started as `app popups` runs the API with
  `APP_ONLY=popups`: the core modules plus only `PopupsModule`, and only Popups' routes and
  `/api/v1/health` answer (everything else is a 404 there, so it never runs the scheduler's
  jobs). The main API runs with `EXTERNAL_APPS=popups` and `POPUPS_URL`: it loads only
  `PopupsDataModule` (the purger, so uninstalled stores' forms are still deleted) and passes
  every request under Popups' route prefixes on to `POPUPS_URL`, or answers 503
  `APP_UNAVAILABLE` while it's down. The prefixes are read from `PopupsModule`'s controllers,
  so **every Popups controller must be listed in `PopupsModule`** and use a prefix of its own.
  Code: `apps/api/src/app-split/` (the list of app modules is `store-app-modules.ts`); with
  neither setting (dev, tests, Vercel) the API loads Popups itself, as before.
- **Not here yet.** The database tables (`packages/database`), the shared types and
  validation (`@cartforge/types`, `@cartforge/validation`), the storefront's `sfp-*`
  styles (`apps/storefront/src/app/globals.css`) and the API tests
  (`apps/api/test/popups*.e2e.test.ts`, which test through the whole API).
