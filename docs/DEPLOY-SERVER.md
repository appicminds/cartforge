# Running ShopsYard on your own server

One Linux server runs everything: the website and merchant admin at `https://DOMAIN`, every
store at `https://<handle>.DOMAIN`, and merchants' own domains. Certificates are automatic.

Files: `infrastructure/docker/` (`Dockerfile`, `entrypoint.sh`, `compose.yml`, `caddy/`).
Images are built by GitHub Actions (`.github/workflows/images.yml`) and published, private, to
`ghcr.io/appicminds/shopsyard-app` and `ghcr.io/appicminds/shopsyard-caddy`.

## What runs

| Container      | Job                                                                           |
| -------------- | ----------------------------------------------------------------------------- |
| `caddy`        | HTTPS on 80/443. `DOMAIN` → admin and API; every other host → storefront      |
| `admin`        | Website, sign-up and the merchant admin                                       |
| `api`          | REST API; uploaded images live in the `storage` volume                        |
| `app-popups`   | The Popups app's API on its own (the API passes Popups' requests on to it)    |
| `app-wishlist` | The Wishlist app's API on its own, the same way                               |
| `storefront`   | All stores, found by host name                                                |
| `scheduler`    | Timed jobs: scheduled sales, video compression (every 5 minutes), app emails  |
| `postgres`     | Database (`pgdata` volume)                                                    |
| `redis`        | Sessions, rate limits                                                         |
| `backup`       | Nightly `pg_dump` plus the secrets file, kept 14 days in the `backups` volume |
| `init`         | First start only: creates the server's secrets in the `secrets` volume        |
| `migrate`      | Every start: database migrations; promotes `PLATFORM_ADMIN_EMAIL`             |

Secrets (`SESSION_SECRET`, `APP_ENCRYPTION_KEY`, the database password…) are generated **on the
server** the first time and never leave it, except in the backups. **Never change
`APP_ENCRYPTION_KEY`**: it unlocks stored payment credentials and two-factor secrets.

## DNS (at the domain registrar)

| Type  | Name     | Value         |
| ----- | -------- | ------------- |
| A     | `@`      | the server IP |
| A     | `*`      | the server IP |
| A     | `stores` | the server IP |
| CNAME | `www`    | `DOMAIN`      |

Merchants then connect their own domains from **Settings → Domains**: a TXT record
(`_shopsyard-verify`), an A record to the server IP for a root domain, or a CNAME to
`stores.DOMAIN` for a subdomain such as `www`.

## First install

1. **Server:** Ubuntu with Docker. Ports 80 and 443 open; nothing else listening on them.
2. **Images:** push to the branch; wait for the "Server images" workflow to finish.
3. **Registry login (once, on the server):** create a GitHub token (classic) with only the
   `read:packages` scope. In the server's terminal (Hostinger: VPS → Browser terminal):

   ```bash
   docker login ghcr.io -u YOUR_GITHUB_USERNAME
   ```

   Paste the token when asked for the password. It is stored on the server only.

4. **Start the project** (Hostinger Docker Manager, or `docker compose up -d` with the file)
   named `shopsyard`, from `infrastructure/docker/compose.yml`, with these settings:

   ```
   DOMAIN=shopsyard.com
   ACME_EMAIL=you@example.com
   PLATFORM_IP=<server IPv4>
   PLATFORM_ADMIN_EMAIL=you@example.com
   ```

5. **Your account:** open `https://DOMAIN/signup` and sign up with `PLATFORM_ADMIN_EMAIL`, then
   restart the project once. That account becomes the platform admin (**Platform → All stores**).

## Bringing a store over from another ShopsYard site

Products (with images, variants, stock, categories and collections) copy through the admin API.
Create the store on this server first (sign up), then on the server:

```bash
cd /opt/shopsyard && docker compose pull api
docker compose run --rm -it --no-deps --entrypoint node \
  -e FROM_API=https://cartforge-app.vercel.app -e TO_API=https://shopsyard.com -e MODE=copy \
  -e FROM_STORE=<old handle> -e FROM_EMAIL=<old login> \
  -e TO_STORE=<new handle> -e TO_EMAIL=<new login> \
  api apps/api/scripts/move-products.mjs
```

Passwords are asked for and not shown. Add `-e DRY_RUN=1` to see the list first. Safe to re-run.
Then the look of the store — the live theme with its logo, banners and every section, menus,
pages, and blogs with their posts — with the same settings and `copy-store-design.mjs`
(`-e PUBLISH=0` keeps the copied theme unpublished for a check first).
Not copied: orders, customers, shipping, tax and payment settings (set these up again).

## Updating a store that already uses Noor

Theme updates apply to newly added themes. To bring a store's current Noor theme up to date
(keeping its logo, banners and texts) and convert XS–2XL × Length abayas to inch sizes:

```bash
cd /opt/shopsyard && docker compose pull api
docker compose run --rm -it --no-deps --entrypoint node \
  -e CF_API=https://shopsyard.com -e STORE=<handle> -e EMAIL=<owner login> -e DRY_RUN=1 \
  api apps/api/scripts/apply-noor-update.mjs
```

The password is asked for and not shown. Remove `-e DRY_RUN=1` to apply; `-e PUBLISH=0` saves the
theme without publishing it. Safe to re-run.

## Updates (automatic)

**Merge into the live branch and the server updates itself:**

1. GitHub Actions ("Server images") builds the new images and, once CI has passed on that commit,
   tags them `live` (the release gate: `docs/RELEASE-CHECKS.md`). Only the live
   branch does (`production`, the repository's default branch; `main` too); other branches publish
   `branch-<name>` and their commit SHA, so work in progress never goes live. Vercel never deploys
   it: every `apps/*/vercel.json` has `"git": { "deploymentEnabled": false }`, so the VPS is the
   only place `production` goes. (To use Vercel as a dev server later, change that to
   `{ "production": false }`: every branch but `production` then gets a Vercel preview.)
2. The `updater` container on the server checks every 3 minutes (`AUTO_UPDATE_MINUTES`; `0` turns
   it off). It pulls the app's images by the same tags the services run (`SHOPSYARD_TAG`, default
   `live`), so the two can't disagree. When a container isn't on the newest image it restarts the
   app on it, then checks that every container really moved and is running: the log says
   `updated: running <commit>`, or `update FAILED, not running the new version: …` if one
   didn't. Database migrations are first rehearsed on a copy of the live database
   (`shopsyard_check`, removed afterwards; `REHEARSAL_MAX_MB`, default 4096, caps a full copy,
   above it only the structure is copied): if they fail there, the log says `database rehearsal
   FAILED on a copy` and nothing is touched. Then they run on the live database, on their own
   with the new image, while the old version keeps serving; if they fail, nothing is stopped, the log says `database update FAILED: the
site keeps running the old version` with the error (once per version), and the next version
   is tried when it's published. Updating stops and restarts
   `postgres` and `redis` briefly (they wait on `init`, which every new version recreates). If an
   update fails part-way, the updater retries it once, and on every check it starts `postgres` or
   `redis` again if either is down, so a failed update can't leave the store without its database.
3. GitHub Actions then waits for the server to report the new commit at
   `https://DOMAIN/api/v1/health` (`"commit"`). If the server hasn't switched within 20 minutes, the
   "Server images" run goes red ("server" job), so a deploy that didn't happen doesn't go unnoticed.
   It checks `SITE_URL`; set the repository variable `SERVER_URL` if the server is elsewhere, or
   `SERVER_CHECK=off` to skip it.

From merge to live on the server takes about 10 minutes (the image build is most of it). See what
the updater did: `docker compose logs updater` in `/opt/shopsyard`. See what's live: open
`https://DOMAIN/api/v1/health` and compare `commit` with the live branch's latest commit.

**One-time setup on an existing server** (and again whenever `compose.yml` changes, as the server
keeps its own copy): update the project's compose file from
`infrastructure/docker/compose.yml` (Hostinger Docker Manager: the project → edit the YAML → paste →
Deploy; or replace `/opt/shopsyard/compose.yml` and run `docker compose up -d`). The updater uses the
registry login made with `docker login ghcr.io` (set up earlier in this guide), so keep that in place.

**By hand** (e.g. right after a merge, without waiting): `docker compose pull && docker compose up -d`.

**A migration failed** (`database update FAILED` in the updater's log, or `Error: P3009 … migration
… failed` from `docker compose logs migrate`): Prisma won't apply anything after a failed migration
until it's cleared. See why it failed:

```bash
docker compose exec postgres psql -U shopsyard -d shopsyard -c "select migration_name, logs from _prisma_migrations where finished_at is null and rolled_back_at is null;"
```

Fix the cause, then mark the failed migration as rolled back so the next start runs it again
(what `prisma migrate resolve --rolled-back` does), and restart the updater, which remembers a
failed version until it restarts:

```bash
docker compose exec postgres psql -U shopsyard -d shopsyard -c "update _prisma_migrations set rolled_back_at = now() where migration_name = '<migration_name>' and finished_at is null;"
```

```bash
docker compose restart updater
```

Only do this when the failed migration changed nothing (its error says so, or its change isn't in
the database). If it did apply, set `finished_at = now()` instead of `rolled_back_at`.
**Pin a version:** set `SHOPSYARD_TAG` to a commit's short SHA; the updater then stays on it.
**Roll back:** set `SHOPSYARD_TAG` to the previous commit's short SHA and redeploy, or revert the
merge on the live branch.

## Popups in its own container (`app-popups`)

Popups' server code runs in its own container, `app-popups` (same image, `app popups`), so a
crash or a slow query in Popups can't take down the API. Caddy sends Popups' paths
(`/api/v1/popups/…`, `/api/v1/storefront/popups/…`) straight to it; the API passes on those
that reach it (the storefront calls the API). If `app-popups` is down, Popups answers
`503 APP_UNAVAILABLE` and everything else keeps working. The updater updates and restarts
`app-popups` like the other containers.

**First attempt (27 Dec 2026) failed:** reading `extra.env` overwrote the app's name in the
start script, so `app-popups` kept crashing (`APP_ONLY: unknown app "CARTFORGE_PREVIEW_APPS"`),
and the updater, seeing it down, restarted everything while `api` was starting. Both are fixed
(`scripts/test-entrypoint.sh` checks the first in CI; the updater no longer counts a crashing
`app-*` container as a reason to restart the site). Wait for the image with the fix before
trying again.

**Turning it on (once, after the merge).** It needs the new `compose.yml` on the server. Until
then nothing changes: the new images work with the old file exactly as before. First wait
until the "Server images" run for the merge is green and `https://DOMAIN/api/v1/health`
shows its commit. Then, on the server:

```bash
cd /opt/shopsyard && cp compose.yml compose.yml.before-app-popups
```

Put the new file in place: `infrastructure/docker/compose.yml` from the live branch, pasted
over `/opt/shopsyard/compose.yml` (or, in Hostinger's Docker Manager: the project → edit the
YAML → paste → Deploy, which also runs the next step). Then:

```bash
docker compose -p shopsyard up -d
```

This starts `app-popups`, restarts `api` with its new settings and recreates the `updater`
with the new list of containers.

**Check it:**

```bash
docker compose -p shopsyard ps app-popups api
```

Both should say `Up … (healthy)` (give `app-popups` up to a minute).

```bash
docker compose -p shopsyard logs --tail 30 app-popups
```

It should end with `Nest application successfully started`.

```bash
docker compose -p shopsyard exec api node -e "fetch('http://app-popups:4000/api/v1/health/ready').then(r=>r.text()).then(console.log)"
```

It should print `{"status":"ok",…}`. Then open a store's Popups screen in the admin, and a
storefront with a form on.

**Roll back** (Popups goes back into the API; nothing in the database changes):

```bash
cd /opt/shopsyard && cp compose.yml.before-app-popups compose.yml
```

```bash
docker compose -p shopsyard up -d --remove-orphans
```

`--remove-orphans` stops and removes `app-popups`. Caddy notices within seconds and sends
Popups' paths to the API again.

Pinning `SHOPSYARD_TAG` to a commit from before `app-popups` existed needs the old
`compose.yml` too: older images don't know the `app popups` role, so `app-popups` would keep
restarting (Popups itself would still work, from the API).

### Popups' own image (`shopsyard-app-popups`)

`app-popups` runs its own image, `ghcr.io/appicminds/shopsyard-app-popups`: the API alone with
Popups, without the admin, the storefront or ffmpeg. "Server images" rebuilds each image only
when a file it uses changed since the commit its `live` image was built from
(`scripts/images-to-build.sh`, tested in CI):

| Change                                                                  | Rebuilt      | Restarted on the server     |
| ----------------------------------------------------------------------- | ------------ | --------------------------- |
| Popups' server code (`store-apps/popups/api/`)                          | Popups image | `app-popups` only           |
| Popups' data module, its index, or a `@Controller(...)` path            | both         | everything                  |
| Admin, storefront, Popups' screens, another app, Caddyfile, compose.yml | main image   | everything but `app-popups` |
| The main API, a shared package, the Dockerfile, the lockfile            | both         | everything                  |

An image that isn't rebuilt gets the commit's tag on its live image, so every commit has every
image and `SHOPSYARD_TAG=<commit>` still works. The server check reads the main API's
`/api/v1/health`: `commit` for the main image and `apps.<key>.commit` for each app
(`apps.popups.commit`, `apps.wishlist.commit`, `apps.reviews.commit`). The apps with their own image are listed once,
in `STORE_APPS` at the top of `.github/workflows/images.yml`.

**Turning it on (once, after the merge).** Same as before: copy the new `compose.yml` out of
the API container once the release is live (it only changes `app-popups`' `image:` line).

```bash
cd /opt/shopsyard && cp compose.yml compose.yml.before-popups-image
```

```bash
docker compose -p shopsyard exec -T api cat /app/infrastructure/docker/compose.yml > compose.yml.new
```

```bash
docker compose -p shopsyard -f compose.yml.new config --quiet && grep -c shopsyard-app-popups compose.yml.new
```

```bash
cp compose.yml.new compose.yml && docker compose -p shopsyard up -d
```

Then `docker compose -p shopsyard ps app-popups` should show the `shopsyard-app-popups` image
and `(healthy)`. Until this is done, `app-popups` keeps running the main image: it still works,
but a Popups-only release won't reach it and the server check for it goes red.

## Wishlist in its own container (`app-wishlist`)

Wishlist runs apart the same way as Popups: its own container `app-wishlist`, its own image
`ghcr.io/appicminds/shopsyard-app-wishlist`, and the API passes its routes (`/wishlist/*`,
`/storefront/wishlist/*`) on to it. Its timed emails and the clean-up after an uninstall stay in
the main API (the scheduler calls it), and so do back-in-stock emails (inventory sends them).
The image table above holds for every app: a change to `store-apps/wishlist/api/` rebuilds and
restarts only `app-wishlist`. The server check reads `apps.wishlist.commit`.

**Turning it on (once, after the merge).** Copy the new `compose.yml` out of the API container
once the release is live, as above. The new file sets `EXTERNAL_APPS: popups,wishlist` on the
API and adds `app-wishlist`. Until then, Wishlist keeps running inside the main API and works,
but a release that changes only Wishlist's server code won't reach it (the server check warns).

```bash
cd /opt/shopsyard && cp compose.yml compose.yml.before-app-wishlist
```

```bash
docker compose -p shopsyard exec -T api cat /app/infrastructure/docker/compose.yml > compose.yml.new
```

```bash
docker compose -p shopsyard -f compose.yml.new config --quiet && grep -c shopsyard-app-wishlist compose.yml.new
```

```bash
cp compose.yml.new compose.yml && docker compose -p shopsyard up -d
```

If `up -d` ends with `api ... exited (143)`, `api` was stopped while starting: before
December 28 the new updater (recreated by the same `up -d`) checked for updates at once and
restarted the site. Run `docker compose -p shopsyard up -d` again; it starts what was stopped.
Since then the updater waits a minute after it starts, and skips a check while any container
is still starting.

Then `docker compose -p shopsyard ps app-wishlist api` should show both `(healthy)`. To undo:

```bash
cd /opt/shopsyard && cp compose.yml.before-app-wishlist compose.yml && docker compose -p shopsyard up -d --remove-orphans
```

## Reviews in its own container (`app-reviews`)

Reviews runs apart the same way: container `app-reviews`, image
`ghcr.io/appicminds/shopsyard-app-reviews`. Its storefront routes sit next to the main
system's, so Caddy sends them to the API, which passes them on. Review requests, reminders,
the weekly summary, CSV imports and the clean-up stay in the main API. It gets 1 GB of memory:
shoppers' review videos can arrive in memory.

**Turning it on (once, after the merge).** Copy the new `compose.yml` out of the API container
once the release is live. It sets `EXTERNAL_APPS: popups,wishlist,reviews` and adds
`app-reviews`. Until then, Reviews keeps running inside the main API and works.

```bash
cd /opt/shopsyard && cp compose.yml compose.yml.before-app-reviews
```

```bash
docker compose -p shopsyard exec -T api cat /app/infrastructure/docker/compose.yml > compose.yml.new
```

```bash
docker compose -p shopsyard -f compose.yml.new config --quiet && grep -c shopsyard-app-reviews compose.yml.new
```

```bash
cp compose.yml.new compose.yml && docker compose -p shopsyard up -d
```

Then `docker compose -p shopsyard ps app-reviews api` should show both `(healthy)`. To undo:

```bash
cd /opt/shopsyard && cp compose.yml.before-app-reviews compose.yml && docker compose -p shopsyard up -d --remove-orphans
```

## Database logins

All the data is in one Postgres database (`shopsyard`). Each store app's tables are in its own
schema, reached by its own login (plan: "Each app's own database schema and login"). Raw SQL
names an app table with its schema, as `"reviews"."reviews"`: the old names in `public` were
removed in migration `20261229500000_drop_app_table_aliases`.

| Login          | Used by                                 | Can use                      | Password in `secrets.env`  |
| -------------- | --------------------------------------- | ---------------------------- | -------------------------- |
| `shopsyard`    | `api`, `migrate`, `backup`, `scheduler` | everything (owner)           | `POSTGRES_PASSWORD`        |
| `app_popups`   | `app-popups`                            | schema `popups`, and below   | `APP_POPUPS_DB_PASSWORD`   |
| `app_reviews`  | `app-reviews`                           | schema `reviews`, and below  | `APP_REVIEWS_DB_PASSWORD`  |
| `app_wishlist` | `app-wishlist`                          | schema `wishlist`, and below | `APP_WISHLIST_DB_PASSWORD` |

**What `app_popups` may use in the main system** (migration
`20261229200000_popups_login_rights`): exactly what its container was seen using, found by
running the Popups tests on this login with every statement logged. CI runs them that way on
every change (`TEST_APPS_APART=popups`), so a missing right fails there, not on the live site.

| Tables                                                                                                                      | Rights                                                      |
| --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `sessions`, `store_memberships`, `roles` (signing a merchant in)                                                            | read; `sessions.last_seen_at` update                        |
| `users`                                                                                                                     | read `id`, `email`, `name`, `status` only                   |
| `stores`, `store_apps`, `store_domains`, `themes`, `sales`, `products`, `product_variants`, `product_media`, `media_assets` | read                                                        |
| `discounts` (signup codes), `audit_logs`                                                                                    | read, add                                                   |
| `discount_redemptions`                                                                                                      | read                                                        |
| `orders`                                                                                                                    | read `id`, `store_id`, `placed_at`, `total_minor` only      |
| `customers` (a subscriber who accepts marketing)                                                                            | read, add and update name, phone and marketing consent only |

It can never read passwords, two-factor secrets or order keys, nor change or delete orders,
products or staff (`apps/api/test/app-schemas.e2e.test.ts`). The `app-popups` start script
uses this login once `init` has made its password, else the main one; the health page shows
which, as `apps.popups.db_login`.

## App API secrets

Each store app also has an app secret in `secrets.env`: `APP_REVIEWS_API_SECRET`,
`APP_POPUPS_API_SECRET`, `APP_WISHLIST_API_SECRET`. The `init` container adds a missing one on
the next start, like the database passwords, so there's nothing to do by hand. An app swaps
its secret for a one-hour token for one store (`docs/APPS.md` §9). Changing a secret only
makes that app ask for new tokens; tokens already given keep working until they run out.
No app login can read the token table (`app_api_tokens`).

**What `app_wishlist` may use in the main system** (migration
`20261229300000_wishlist_login_rights`): found the same way (`TEST_APPS_APART=wishlist`, also
in CI), plus what the background emails use, which the tests don't reach.

| Tables                                                                                                                                                                                         | Rights                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `sessions`, `store_memberships`, `roles` (signing a merchant in)                                                                                                                               | read; `sessions.last_seen_at` update                                                                                            |
| `users`                                                                                                                                                                                        | read `id`, `email`, `name`, `status` only                                                                                       |
| `customer_sessions` (a signed-in shopper's list)                                                                                                                                               | read; `last_seen_at` update                                                                                                     |
| `customers`                                                                                                                                                                                    | read `id`, `store_id`, `email`, `first_name`, `accepts_marketing` only; add one with marketing consent, and update that consent |
| `stores`, `store_domains`, `themes`, `sales`, `markets`, `labels`, the catalog (`products`, variants, options, categories, tags, photos) and stock (`inventory_levels`, `inventory_locations`) | read                                                                                                                            |
| `store_apps`                                                                                                                                                                                   | read; update the app's `settings`                                                                                               |
| `stock_alerts` (Notify me)                                                                                                                                                                     | read, add, mark sent                                                                                                            |
| `orders`, `order_items` (the dashboard's sales from wishlist emails)                                                                                                                           | read `id`, `store_id`, `placed_at`, `total_minor`, `email` and `order_id`, `product_id` only                                    |
| `audit_logs`                                                                                                                                                                                   | read, add                                                                                                                       |

The same limits hold: no passwords, two-factor secrets or order keys, and no changing orders,
products or staff. Health: `apps.wishlist.db_login`.

**What `app_reviews` may use in the main system** (migration
`20261229400000_reviews_login_rights`): found the same way (`TEST_APPS_APART=reviews`, also in
CI), plus the unused-photo sweep and the ratings reset, which the tests don't reach.

| Tables                                                                             | Rights                                                                                             |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `sessions`, `store_memberships`, `roles` (signing a merchant in)                   | read; `sessions.last_seen_at` update                                                               |
| `users`                                                                            | read `id`, `email`, `name`, `status` only                                                          |
| `customer_sessions` (a signed-in shopper reviewing or asking)                      | read; `last_seen_at` update                                                                        |
| `customers`                                                                        | read `id`, `store_id`, `email` only                                                                |
| `stores`, `store_apps`, `store_domains`, `sales`                                   | read; the app's `settings`; `stores.updated_at` only, for the "Add to theme" lock                  |
| `themes`, `pages` ("Add to theme", the All reviews page)                           | read; update a theme's content; add a page and publish it                                          |
| `products`, `product_variants`, `product_media`                                    | read; update the stars kept on a product (`rating_avg`, `rating_count`)                            |
| `media_assets`, `media_derivatives`, `media_references` (review photos and videos) | read, add; mark unused photos deleted; remove a photo's link                                       |
| `discounts` (thank-you codes)                                                      | read, add                                                                                          |
| `orders`, `order_items` (review requests, the dashboard's sales)                   | read the customer, email, name, addresses, status, dates and totals, and the products bought, only |
| `fulfillments`                                                                     | read (when an order shipped or arrived)                                                            |
| `order_events`, `outbox_events`, `audit_logs`                                      | read, add                                                                                          |

The same limits hold: no passwords, two-factor secrets or order keys, and no changing orders,
products (beyond their stars) or staff. Health: `apps.reviews.db_login`.

**Where the passwords are kept.** Never in the repository. `init` creates each password once
and adds it to the server's secrets file, `/secrets/secrets.env` in the `secrets` volume. That
file is copied next to every nightly backup (`backups` volume, `secrets-<date>.env`). The
`migrate` step gives each login its password on every update. To read them on the server:

```bash
cd /opt/shopsyard && docker compose -p shopsyard exec -T api grep -E '^(POSTGRES_PASSWORD|APP_[A-Z]+_DB_PASSWORD)=' /secrets/secrets.env
```

Keep a copy in your password manager too. Don't change a password by hand in Postgres: the next
update sets it back to the one in `secrets.env`. To change one, edit it in `secrets.env` and run
`docker compose -p shopsyard up -d migrate`.

## Settings added later (email, storage keys)

Extra settings go in `extra.env` in the `secrets` volume, read after the built-in ones. Example,
sending email with Resend (the key is typed at the prompt, not shown):

```bash
docker run --rm -it -v shopsyard_secrets:/s alpine sh -c 'read -s -p "Resend API key: " k; echo; printf "EMAIL_PROVIDER=resend\nRESEND_API_KEY=%s\nEMAIL_FROM=\"ShopsYard <no-reply@shopsyard.com>\"\n" "$k" >> /s/extra.env'
```

Then restart the project. The sender's domain must be verified in Resend. Customer emails show the
store's name as the sender ("Silsila Studio <no-reply@…>") and replies go to the store's contact email.

Stores can send from their own address instead (**Settings → General → Email sender**): the admin
adds the store email's domain to your Resend account and shows the DNS records to add; once Resend
finds them, that store's emails come from its store email. For this the Resend key needs **full
access** (a sending-only key can't add domains), and your Resend plan limits how many domains it
can hold.

## Backups

- The `backup` container dumps the database every 24 hours into the `backups` volume and keeps 14
  days. A copy of the secrets file sits next to each dump: a dump without its
  `APP_ENCRYPTION_KEY` loses payment connections and two-factor sign-in.
- Copy backups **off the server** too (provider snapshots, or object storage). List them:
  `docker run --rm -v shopsyard_backups:/b alpine ls -lh /b`.
- A dump holds every schema (`public`, `reviews`, `popups`, `wishlist`) and the apps' rights.
  On a new server, run `migrate` once first so the app logins exist, then restore.
- Restore into an empty database:
  `docker compose exec -T postgres pg_restore -U shopsyard -d shopsyard --clean < file.dump`.
- Uploaded images are in the `storage` volume; include it in server snapshots.

## Certificates

Caddy issues one certificate per host on first visit, after asking the API whether the host
belongs to a store (`/api/v1/platform/domains/tls-check`), so random names never get one.
Let's Encrypt allows about 50 new certificates per week for one registered domain (store
subdomains count against `DOMAIN`); Caddy falls back to ZeroSSL when that runs out. With many
sign-ups a week, move DNS to a provider Caddy can use for a wildcard certificate (Cloudflare).

## Troubleshooting

| Symptom                           | Look at                                                                                                                          |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Nothing loads                     | `docker compose ps`; Caddy logs; DNS points at the server                                                                        |
| Certificate errors on a new store | Caddy logs; `curl https://DOMAIN/api/v1/platform/domains/tls-check?domain=HOST`                                                  |
| API restarting                    | `api` logs: it lists missing or invalid settings on start                                                                        |
| Popups says "isn't available"     | `docker compose ps app-popups`; `docker compose logs --tail 40 app-popups`                                                       |
| Wishlist says "isn't available"   | `docker compose ps app-wishlist`; `docker compose logs --tail 40 app-wishlist`                                                   |
| Reviews says "isn't available"    | `docker compose ps app-reviews`; `docker compose logs --tail 40 app-reviews`                                                     |
| Emails not arriving               | `EMAIL_PROVIDER=resend` in `extra.env`; sender domain verified; `docker compose logs api \| grep -i email` shows Resend's reason |
