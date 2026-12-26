# Popups (`@shopsyard-app/popups`)

The Popups app (docs/APPS.md §7): signup forms on the storefront, their subscribers and
welcome codes. It lives in its own folder so that it can later run in its own container
from its own image (plan: "Running apps apart from the main system"). For now the main
apps load it, and nothing about how it works has changed.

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
- **Not here yet.** The database tables (`packages/database`), the shared types and
  validation (`@cartforge/types`, `@cartforge/validation`), the storefront's `sfp-*`
  styles (`apps/storefront/src/app/globals.css`) and the API tests
  (`apps/api/test/popups*.e2e.test.ts`, which test through the whole API).
