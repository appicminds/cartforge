# Apps

Status: **step 1 (app platform) built** (2026-12-09); **step 2 (Reviews core: tables, rating cache, moderation API and admin list) built** (2026-12-10); **step 3 (storefront display) built** (2026-12-10); **step 4 (review requests, write-a-review page, unsubscribe) built** (2026-12-11); **step 5 (product page form, spam rules, thank-you discount) built** (2026-12-11); **step 6 (CSV import and export) built** (2026-12-11); **step 7 (hardening and the full-journey test) built** (2026-12-11). **Phase 2 (steps 8–15: the rest of the design reference) planned** (2026-12-12), see section 6; **steps 8–12 (tab bar, Dashboard, Getting started, Branding; Collecting and the email allowance; Emails; Widgets; Attributes) built** (2026-12-12 to 2026-12-15); **step 13 (Questions) built** (2026-12-16); **step 14 (highlights and share images) built** (2026-12-16); **step 15 (settings tidy-up, Google Shopping feed, 375 px and accessibility pass) built** (2026-12-24); **polish from reference stores (review filters, form icon and name preview) built** (2026-12-24). Reviews are moderated in a list with inline actions rather than on a page of their own. Tasks are in [`TASKS.md`](TASKS.md) → "Apps".

Merchants add features to their store with **apps**, as they know it from Shopify: **Admin → Apps**
shows the App Store and the store's installed apps. The first app is **Reviews**: product reviews
with star ratings, photos, review-request emails, moderation and Google star ratings. It does the
same job as Judge.me on Shopify, but with its own name, screens and look.

## 1. Naming

| Where                | Word                                                                                | Why                                                                              |
| -------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Merchant-facing UI   | **Apps**, **App Store**, **Installed**                                              | What Shopify, BigCommerce and Wix merchants already know                         |
| Code, API and tables | **extensions** (`extensions` module, `store_apps` table, app key such as `reviews`) | `apps/` in the monorepo is already admin/storefront/api/worker; avoids the clash |
| Never                | "Plugins" (WordPress feel), "Add-ons"                                               | "Add-ons" is already product add-ons (SB-19, Products → Add-ons)                 |

## 2. App platform: phase 1 (first-party apps only)

Apps in phase 1 are built by us, inside this repository. Third-party apps (OAuth, API keys,
webhooks, app billing) come with the developer platform (Next 9) and reuse the same
install/uninstall model.

**Catalog.** A static list in `packages/types/src/apps.ts`: `key`, name, short description, icon,
category, the permissions the app needs, the admin pages it adds and the theme blocks it adds.
No database table for the catalog itself.

**Install state.** Table `store_apps`:

| Column                                       | Notes                                       |
| -------------------------------------------- | ------------------------------------------- |
| `id`, `store_id`                             | UUID; unique (`store_id`, `app_key`)        |
| `app_key`                                    | e.g. `reviews`                              |
| `status`                                     | `installed` \| `uninstalled`                |
| `uninstalled_at`                             | Data is deleted 30 days after this          |
| `settings`                                   | JSON, validated by the app's own Zod schema |
| `installed_at`, `installed_by`, `updated_at` |                                             |

- **Install** creates the row with default settings. **Uninstall** keeps the app's data for 30
  days (shown in the confirm dialog) so a reinstall restores it; a daily cron then deletes it.
- **Cron:** `GET /internal/cron/apps` (Bearer `CRON_SECRET`, daily on Vercel) deletes apps
  uninstalled over 30 days ago, through each app's purge function in `extensions.service.ts`.
- **Guard:** `@RequiresApp("reviews")` on an app's admin and storefront endpoints; storefront
  endpoints answer 404 when the app isn't installed. Theme blocks from an uninstalled app render
  nothing (and are marked "App not installed" in the editor).
- **Permission:** new `apps.manage` (install, uninstall, settings), for owners and administrators.
  Each app adds its own permissions (Reviews: `reviews.moderate`).
- **Admin:** sidebar entry **Apps** with an expandable list of installed apps (each opens its own
  pages under `/admin/apps/<key>`), plus **App Store** (cards → app page with "Install").
  Inside an app: a header bar with the app's name and a menu (View in App Store, Uninstall),
  then the app's own tabs. Layout follows the design reference the product owner shared;
  colours, type and components are ShopsYard's own kit (`packages/ui`).
- **Audit:** install, uninstall and settings changes go to `audit_logs`.
- **Outbox:** `app.installed`, `app.uninstalled`, and per-app events (`review.published`…), so
  Next 9 webhooks can deliver them later.

## 3. The Reviews app

### 3.1 What the merchant gets

1. **Collect reviews**
   - **Review-request email** N days after the order's shipment is marked **delivered** (default
     5; or N days after **shipped** when the store doesn't mark deliveries). One email per order
     listing up to 5 products; one reminder after another N days if nothing was written (on/off).
   - The email links to a **write-a-review page** on the storefront with a signed token (no
     sign-in): stars, title, text, up to 5 photos, name as shown ("Ayesha K."). The reviewer is
     marked **verified buyer**.
   - **Write a review** button on the product page for anyone (off by default; can require a
     signed-in customer). These aren't verified.
   - Optional **thank-you discount**: a one-time code (from Discounts) sent after a photo review is
     published. Never conditional on the rating.
2. **Moderate** (Apps → Reviews → Reviews)
   - List with tabs: Pending, Published, Hidden, Spam; filters by stars, product, verified, with
     photos; search; bulk publish/hide/delete.
   - **Auto-publish** rule: off, or publish automatically from N stars and up (default 4★).
     Reviews below it wait in Pending. Profanity and link-heavy text always wait.
   - **Reply** publicly as the store; the reviewer is emailed the reply.
   - **Feature** (pin) a review to the top of its product.
3. **Show reviews** (theme blocks, every theme; see 3.4)
   - Product page: star summary under the title; full reviews section with rating breakdown,
     photo strip, sort (newest, highest, lowest, with photos), filter by stars, "Load more".
   - Product cards (collections, search, related products): small stars + count.
   - "All reviews" carousel section for the home page (replaces typed-in Testimonials).
   - Google: `aggregateRating` and `review` in the existing Product JSON-LD (SF-07).
4. **Import / export**
   - CSV import with column matching (Judge.me, Shopify Product Reviews, Loox, Yotpo exports, or
     any sheet with product handle/SKU, rating, body, name, email, date, photo URLs). Imported
     reviews keep their date and are marked "Imported". Runs in steps like product import (AD-02).
   - CSV export of all reviews.
5. **Settings** (Apps → Reviews → Settings): request timing and reminder, auto-publish rule,
   who may write, star color (default: theme accent), show reviewer's country, email texts.

**Later (not in v1):** product Q&A and video reviews (both now in phase 2, section 6), store-wide (site) reviews, reviews shared
across variants of grouped products, review-request SMS/WhatsApp, AI summary of reviews,
syndication to Google Shopping feeds.

### 3.2 Data model

All tables carry `store_id`, UUID keys, `created_at`/`updated_at`; every query filters by store.

**`reviews`**

| Column                                   | Notes                                                                        |
| ---------------------------------------- | ---------------------------------------------------------------------------- |
| `product_id`                             | FK products, `onDelete: Cascade`                                             |
| `variant_id`                             | Nullable; the variant bought, shown as "Size: M"                             |
| `order_id`, `customer_id`                | Nullable; set for verified reviews                                           |
| `rating`                                 | SmallInt 1–5 (check constraint)                                              |
| `title`, `body`                          | `title` ≤ 120, `body` ≤ 5000; plain text, stored as typed, escaped on output |
| `author_name`, `author_email`            | Email lower-cased, never shown publicly                                      |
| `author_country`                         | ISO code from the order's shipping address                                   |
| `status`                                 | enum `pending`, `published`, `hidden`, `spam`                                |
| `source`                                 | enum `email_request`, `storefront`, `import`, `admin`                        |
| `verified`                               | Bool, true only when linked to an order line for this product                |
| `featured`                               | Bool                                                                         |
| `reply_body`, `replied_at`, `replied_by` | Store's public reply                                                         |
| `published_at`                           | Set on first publish                                                         |
| `submitted_ip_hash`                      | For spam limits; no raw IPs                                                  |

Indexes: (`store_id`, `product_id`, `status`, `published_at desc`), (`store_id`, `status`,
`created_at desc`). Unique (`order_id`, `product_id`) where `order_id` is set: one verified review
per product per order (editing replaces it).

**`review_media`**: `review_id`, `media_asset_id` (existing media pipeline, derivatives,
`media_references` so deletes are safe), `position`. Max 5 per review, images only in v1.

**`review_requests`**: `order_id` (unique), `customer_email`, `send_at`, `sent_at`,
`reminder_at`, `reminder_sent_at`, `completed_at`, `canceled_at` (order canceled or fully refunded,
or the customer unsubscribed). The token in the email is signed (like preview tokens) and carries
the request id; it works for 60 days.

**`review_unsubscribes`**: (`store_id`, `email`) unique. The email footer link adds a row; no
more requests to that address from that store.

**Rating cache on `products`**: `rating_avg` (Decimal 3,2) and `rating_count` (Int), updated in
the same transaction as any publish/hide/delete. Lets cards and collection sort ("Top rated")
read stars without a join. Zero/null when the app isn't installed.

### 3.3 API

Admin (session + `X-Store-Id`, `@RequiresApp("reviews")`):

| Method & path                                                                                 | Permission                        |
| --------------------------------------------------------------------------------------------- | --------------------------------- |
| `GET /apps` · `POST /apps/:key/install` · `DELETE /apps/:key` · `PATCH /apps/:key/settings`   | `apps.manage` (GET: `store.read`) |
| `GET /reviews` (tabs, filters, search, cursor) · `GET /reviews/:id`                           | `products.read`                   |
| `PATCH /reviews/:id` (status, featured, reply) · `POST /reviews/bulk` · `DELETE /reviews/:id` | `reviews.moderate`                |
| `POST /reviews` (add by hand, source `admin`)                                                 | `reviews.moderate`                |
| `POST /imports/reviews/preview` + import steps · `GET /reviews/export.csv`                    | `reviews.moderate`                |
| `GET /reviews/stats` (average, count by stars, pending count for the sidebar badge)           | `products.read`                   |

Storefront (public, store resolved from host; 404 when not installed):

| Method & path                                     | Notes                                                                                             |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `GET /storefront/products/:handle/reviews`        | Published only; sort, stars filter, cursor; summary                                               |
| `GET /storefront/reviews/featured`                | For the home-page carousel                                                                        |
| `GET /storefront/review-requests/:token`          | Products to review for that order                                                                 |
| `POST /storefront/review-requests/:token/reviews` | Verified review; photos sent with it (multipart, ≤ 5 × 5 MB, images only) into the media pipeline |
| `POST /storefront/products/:handle/reviews`       | Unverified review, when allowed; rate-limited, honeypot                                           |
| `POST /storefront/review-unsubscribe/:token`      |                                                                                                   |

Public responses never include email, IP hash, order or customer ids. Storefront pages that show
reviews are revalidated (existing `revalidation.ts`) when a review on that product changes status.

### 3.4 Theme blocks and sections

Added to `packages/theme-engine` as app blocks, available in every theme (Foundry, Noor, Bazaar,
Minimal) and in the custom section builder:

- **Product information → Star rating** (under the title): stars, average, "(24 reviews)", links
  to the reviews section. Hidden when there are no reviews (setting: or "No reviews yet").
- **Section → Product reviews**: heading, summary with breakdown bars, photo strip, list with
  sort/filter, "Write a review" button, reviews per page (5–20), color scheme.
- **Product card → stars** setting on product grids, collection, search and related products.
- **Section → Reviews carousel**: featured or latest 4★+ reviews with product links. Merchants
  add it from "Add section" (Apps); typed-in Testimonials keep working alongside it.

As built (step 3): app sections and blocks carry `requires_app`; the editor offers them and the
storefront renders them only while the app is installed. Every preset carries the Star rating
block and the Product reviews section, and the first install adds both to the store's existing
themes (draft and published), so stars appear without opening the editor. Uninstalling hides
them; nothing is removed from the theme. Star colour follows the theme's accent colour (a
separate star-colour setting is not built). "Load more", sort and the stars filter use a server
action; the first page is part of the cached product page.

Stars are SVG with `aria-label="4.6 out of 5 stars"`; colors meet WCAG AA against the scheme.

### 3.5 Background work

Vercel has no long-running worker, so (like Sales) due work runs from **cron** plus "as the store
is used", and `apps/worker` runs the same functions on the own-server deploy:

- `POST /internal/cron/reviews` (Bearer `CRON_SECRET`, hourly on the server, daily on Vercel):
  create `review_requests` for newly delivered/shipped orders, send due requests and reminders
  (batches of 100), and after uninstall + 30 days delete the app's data.
- Emails go through the existing `mail/` module and store branding (`store-brand.ts`): review
  request, reminder, reply notification, thank-you code, new-review alert to the store (daily
  digest, on/off). Every customer email has the unsubscribe link.

As built (step 4):

- The cron is `GET /internal/cron/reviews` (Vercel Cron sends GET), daily at 09:00 UTC on Vercel
  and hourly from the Docker `scheduler` service, which now also runs the daily apps purge. There
  is no separate worker job: the scheduler calls the same endpoint.
- A request is created for orders whose first shipment is after the app was installed (and no
  more than 60 days ago), so installing never emails old customers. While a request waits, its
  date is recomputed each run: latest delivery + `request_delay_days`, else latest shipment +
  `request_after_shipped_days`. Canceled and refunded orders, unsubscribed addresses and orders
  with nothing left to review are skipped (`skip_reason`).
- The link is `/reviews/write/<token>`: the request id plus an HMAC over it (SESSION_SECRET), so
  nothing secret is stored and the reminder reuses the same link. It works for 90 days after
  sending, and stops when the app is uninstalled. Up to 5 products per order.
- Rewriting through the link keeps a review the store hid or marked spam as it is; otherwise the
  auto-publish rule applies again (a lower new rating goes back to pending).
- Photos are resized in the browser (longest side 1600 px, JPEG) before upload, then go through
  the media pipeline as `media_assets.origin = 'review'`, which keeps them out of Content → Files.
- Unsubscribing is a button on `/reviews/unsubscribe/<token>` (so link scanners can't trigger
  it). Emails also carry a `List-Unsubscribe` header to that page. Unsubscribes are kept when the
  app's data is purged, so a reinstall still respects them.

As built (step 5):

- "Write a review" sits in the product reviews section when Settings → "Reviews from the product
  page" is not off. `customers` asks shoppers to sign in first (checked only when the button is
  pressed, so product pages stay cached; after signing in they come back to `?review=1` and the
  form opens). `anyone` also asks for an email address, which is never shown.
- A signed-in customer who bought the product gets a verified review tied to that order; one
  review per email per product (spam excluded).
- Spam rules, for every source: more than one link or a blocked word (English and romanized Urdu,
  also with digits for letters) → `pending`. The product page form also holds back reviews sent
  under 3 s after opening and caps 3 per product per IP per day (IP stored only as a salted
  hash), 20 per IP per hour per store. A filled honeypot field → `spam`, though the shopper is
  told it awaits approval.
- Thank-you discount (off by default): when a photo review from an email link or the product
  page is published, automatically or by the merchant, the reviewer gets a single-use
  `THANKS-XXXXXXXX` code for N% off (default 10 %, 30 days), verified buyers only by default.
  At most one code per email per 30 days, one per review. Codes appear under Discounts.

As built (step 6):

- Import uses the store's CSV import jobs (upload → preview → steps with progress), as a
  `reviews` kind that the Reviews app registers; it needs the app installed and
  `reviews.moderate`. Apps → Reviews has Import and Export buttons.
- Formats are recognised from the columns (Judge.me, Shopify Product Reviews, Loox, Yotpo,
  ShopsYard's own export, else "Spreadsheet"). Each row's product is found by handle, SKU,
  product link (`/products/<handle>`) or a product name only one product has; rows without a
  match (or store reviews with no product) are listed and left out.
- Reviews keep their original date, status (published, pending, hidden, spam; unknown values
  publish), reply and up to 5 photo links (downloaded like product images, kept out of Files; a
  link that fails is a warning). Dates in the future become today.
- Imported reviews are verified only when this store has an order with that email and product
  (so "verified" always means a purchase here). Imports don't send thank-you codes or review
  webhooks.
- Importing the same file twice adds nothing: a review with the same product, name, stars and
  date is skipped. The export (`reviews_export_<date>.csv`) reads back the same way.

As built (step 7):

- One browser test walks the whole journey (storefront `review-journey.spec`): Reviews
  installed → checkout → shipped and marked delivered → five days skipped by moving the
  delivery date back → the cron sends the request → the review is written from the link with a
  photo → published → stars under the title, in the reviews section, in JSON-LD and on the
  product card; axe (WCAG 2.1 AA) at each page. The storefront's Playwright config gives an API
  it starts a `CRON_SECRET`.
- Double submits of the product page form (and two imports of one file at once) make one
  review: the duplicate check runs again under a lock inside the saving transaction.
- Review photos nothing uses any more (the review was deleted or edited, a submit failed, the
  app's data was purged) are removed from storage by the reviews cron a day later, in every
  store. Pictures staff also uploaded to Files are library files and never swept.
- `reviews-hardening.e2e` checks that product reviews, featured reviews, product pages and
  search answers carry no emails, IP hashes, order or customer ids.

### 3.6 Abuse and privacy

- Unverified reviews: 3 per IP hash per product per day, honeypot field, min time on form,
  link limit (≤ 1 URL), always `pending` if it fails a check.
- Verified review tokens are single-order and expire; editing via the same link replaces the
  review and sets it back to pending if it had been published below the auto-publish rule.
- The merchant can hide but not edit a customer's words (only their own reply). Imported reviews
  can be edited.
- When customer deletion is built (none yet), it anonymizes their reviews: name becomes
  "Customer", email removed, review stays. Until then the merchant can delete a review on request.
- Google rich results policy: only reviews collected about the product, no self-written ones;
  `admin` source reviews are not included in JSON-LD.

## 4. Build order

| Step | Scope                                                                                                      |
| ---- | ---------------------------------------------------------------------------------------------------------- |
| 1    | App platform: catalog, `store_apps`, install/uninstall/settings API, `apps.manage`, admin Apps + App Store |
| 2    | Reviews core: schema, rating cache, admin moderation list + review page + reply, add by hand               |
| 3    | Storefront display: blocks/sections in theme-engine, storefront endpoints, JSON-LD, revalidation           |
| 4    | Collecting: review requests (cron), email templates, write-a-review page with photo upload, unsubscribe    |
| 5    | Storefront "Write a review", spam rules, thank-you discount                                                |
| 6    | CSV import (Judge.me / Shopify / Loox / Yotpo / any) and export                                            |
| 7    | Hardening: e2e across install → order → delivered → email → review → published → stars on card; a11y       |

Steps 1–3 are usable on their own (merchant adds or imports reviews, shop shows stars) and can go
live before email collection is done.

## 5. Decisions (product owner, 2026-12-09)

1. **App name**: "Reviews".
2. **Price**: free on every plan in v1.
3. **Auto-publish**: 4★ and up by default.
4. **Delivered vs shipped**: request 5 days after delivery; for orders never marked delivered,
   7 days after shipping.
5. **WhatsApp** review requests: later, not v1.

## 6. Phase 2: the full Reviews design

Phase 1 (steps 1–7) built the core: moderation, the main storefront blocks, request emails, the
review form and CSV import/export. Phase 2 builds the rest of the design reference the product
owner shared (the Quoli Figma file). The full requirements are in the **Reviews app PRD**
(a shared doc), written from a frame-by-frame read of every section of that file; this section is
the build plan that follows from it. As in phase 1, the reference gives the screens and what goes
on them; colours, type, icons and components come from ShopsYard's kit (`packages/ui`), storefront
widgets take the live theme's colours and fonts ("Use theme" by default), and no vendor name or
logo is ever shown.

### 6.1 Keep it simple (rules for every phase 2 screen)

The reference has more than a merchant needs. Phase 2 builds what it shows, cut down by four
rules. A screen that breaks one is redesigned before it is built.

1. **Works on install.** Requests on, 4–5★ reviews published automatically, reviews shown on the
   product page. A merchant who never opens Settings still collects and shows reviews.
2. **The theme decides the look.** The only look settings are star colour and icon and the email
   button colour, each "Use theme" by default. Widgets and emails have no colour pickers.
3. **One place per thing, in plain words.** Each setting lives on one page; rare ones sit under
   "More options". No jargon ("UGC", "nuggets", "digest") in the admin.
4. **No feature needs a manual.** Every screen works from its labels, previews and empty states.

### 6.2 App layout

Four tabs: **Dashboard · Reviews · Questions · Settings** (Questions appears with step 13).
Highlights and share images are buttons on a review, not tabs. Request status shows on
ShopsYard's own order page (a "Review request" card with Send now and Cancel), so there is no
Orders tab. Settings has four sub-tabs, each a page of cards with Save, Discard and a "Changes
saved" toast:

- **Collecting**: timing, reminder, auto-publish, photo and video reward, Google Shopping feed
  switch; exclusions, blocked words and past orders under "More options".
- **Look**: "Use theme", star colour and icon, button colour, name and date format. Today's
  Branding page becomes Look.
- **Emails**: one design per email; edit the words, turn blocks on or off, live preview, test send.
- **Notifications**: new-review alert and the weekly summary, with recipients.

### 6.3 Email allowance (ShopsYard plans)

Review requests are the only email that counts against a monthly allowance. The allowance comes
from the store's ShopsYard plan; there is no separate app billing and no feature is locked to a
plan.

| Plan (`stores.plan`) | Review requests a month |
| -------------------- | ----------------------- |
| `trial`              | 10                      |
| `starter`            | 100                     |
| `growth`             | 500                     |
| `scale`              | 1,000                   |

Plans not in the table get Starter's 100. The seeded demo store (Northwind Goods) is on
`growth` so local tests aren't held by the trial's 10.

- **What counts:** one per order, its reminder included, plus each manual request. Reward codes,
  replies to reviews, question answers and merchant emails are free.
- **At the limit:** new requests wait with the status "Waiting for next month" and send when the
  allowance resets on the 1st (store time zone), or straight away if the store upgrades. Nothing is
  lost or sent late twice: a request that waits past its link's expiry gets a fresh expiry.
- **Where it shows:** a meter on the Dashboard ("62 of 100 requests this month") and on Collecting;
  a notice at 80% and at 100%, with an upgrade link to the store's plan page.
- **Until billing ships** (Payment Hub), the numbers live in one config map keyed by plan, so
  changing a limit is a one-line change.

### 6.4 Screens, section by section

| Area                | What we build                                                                                                                                                                                                                                                                                                                                                                                      | Step                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Dashboard           | Six tiles (requests sent, response rate, reviews collected, with photos, average rating, sales from review emails), the email meter, "Needs your attention" (pending reviews and unanswered questions with approve, hide and reply), the Getting started checklist. Period 30/90 days or custom.                                                                                                   | 8 ✅, 9 ✅, 10 ✅   |
| First run           | No wizard. Installing shows one "Reviews are on" screen (what is already on, where reviews show, a link to the storefront), then the checklist.                                                                                                                                                                                                                                                    | 9 ✅                |
| Reviews list        | Status tabs, search, filters for rating, product, has photos, date; publish, hide, delete, public reply, private reply, feature, add highlight, make share image; bulk actions; add by hand; media viewer; export and import.                                                                                                                                                                      | 9 ✅                |
| Video reviews       | MP4/WebM/MOV up to 60 s and 100 MB, one per review, through the video upload pipeline; poster frame; plays in widgets and the viewer.                                                                                                                                                                                                                                                              | 9 ✅                |
| Collecting          | The Collecting page above; manual request from a customer or order (up to 5 products); request card on ShopsYard's order page; photo and video reward (percentage or fixed, single-use code, expiry, sent on approval).                                                                                                                                                                            | 9 ✅                |
| Review form         | One form for popup and page (review link, QR code): stars, photos or video with the reward nudge, title and text, attributes, name and email with consent, thank-you. Styled by the theme.                                                                                                                                                                                                         | 9 ✅                |
| Email allowance     | §6.3: counting, "Waiting for next month", reset and upgrade release, meter and notices.                                                                                                                                                                                                                                                                                                            | 9 ✅                |
| Emails              | Buyer: request, reminder (asks for a photo too), reward code, reply to your review, question answered (step 13). Merchant: new review alert with Publish and Reply buttons, weekly summary. One design each; edit words, toggle blocks, live preview on desktop and mobile, test send, reset. Logo and colours from the theme. Opens and clicks tracked for the sales tile.                        | 10 ✅               |
| Widgets             | Eight blocks with "What to show" settings only: Product reviews (sorts, breakdown, photo strip, helpful, report, store reply, Q&A tab), Star rating, Reviews carousel (one block, style choice), Photo strip, Popup, Badge (one block, 3 styles), Highlights, All reviews page (one click). A gallery on Settings › Look with a preview and "Add to theme". Sample reviews in admin previews only. | 11 ✅, 13 ✅, 14 ✅ |
| Attributes          | Three kinds: Would you recommend it?, 1–5 scale, choice; ready-made examples (Fit, Quality, Value); scope all or chosen products; averages and % recommend on the product page.                                                                                                                                                                                                                    | 12 ✅               |
| Questions           | Storefront ask form and answers; admin tabs Pending, Answered, All; answer, edit, hide; add question; auto-publish answers; answer email.                                                                                                                                                                                                                                                          | 13 ✅               |
| Highlights, sharing | "Add highlight": select a sentence in a review, it shows in the Highlights block. "Share image": 3 templates, square and wide PNG, no options.                                                                                                                                                                                                                                                     | 14 ✅               |
| Tidy-up             | Settings sub-tabs final pass, Google Shopping feed, every screen at 375 px, a11y, full-journey tests.                                                                                                                                                                                                                                                                                              | 15 ✅               |

**Cut from the reference:** the Orders and UGC Ads tabs, Nuggets tab and opportunities, the
first-run wizard, five request designs, negative-review auto-reply, discount code reminder, daily
and monthly digests, per-widget colours and borders, six brand colours, sidebar tab, separate
carousel and badge blocks, customer attributes beyond "choice", international delay, sender domain
setup, plan banners, referral programme, development store, "rate this app" popup, vendor help and
partner-app cards. **Later:** WhatsApp and SMS requests, AI features, revenue attribution by web
pixel, marketplace imports, share to social networks, other integrations.

### 6.5 New data

- `review_requests.status` gains `waiting` (over the month's allowance) and
  `review_requests` gains `counted_month` (`YYYY-MM`, set when the request is sent), so usage is a
  count, with no separate counter to drift.
- `review_attributes` (store, kind `recommend|scale|choice`, question, options or point names,
  required, scope: all or product ids, enabled, position) and `review_attribute_values`.
- `review_media.kind` gains `video` (poster, duration).
- `review_votes` (review, voter hash, helpful), `review_reports` (review, reason, reporter hash).
- `questions` (store, product, asker name, email, body, status `pending|answered|hidden`,
  answer, answered by/at, added by store) and `question_votes`, with the review privacy rules.
- `review_highlights` (store, review, product, text, position).
- `review_email_templates` (store, kind, JSON content, updated by/at); defaults in code, a row
  only when the merchant edits one.
- `review_email_events` (request, kind `delivered|opened|clicked`, at).
- Look, form, notification and reward settings stay in the app's settings JSON.

### 6.6 Build order (phase 2)

| Step  | Scope                                                                                                                                                                                   |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 8 ✅  | Tab bar, Dashboard, Getting started checklist, Branding (becomes Look)                                                                                                                  |
| 9 ✅  | Reviews list and media viewer, video, Collecting page, manual request, order-page card, reward, review form, email allowance and meter, "Reviews are on" screen, Dashboard to six tiles |
| 10 ✅ | Emails: five buyer and two merchant emails, the simple editor, open and click tracking, sales tile                                                                                      |
| 11 ✅ | Widgets: eight blocks, gallery, "Add to theme", all reviews page                                                                                                                        |
| 12 ✅ | Attributes                                                                                                                                                                              |
| 13 ✅ | Questions (storefront, admin, email, attention list)                                                                                                                                    |
| 14 ✅ | Highlights and share images                                                                                                                                                             |
| 15 ✅ | Settings tidy-up, Google Shopping feed, mobile pass, a11y, full-journey tests                                                                                                           |

Each step ends with its tests, docs and a push, as in phase 1, and can go live on its own.

### 6.7 As built: step 8

- **Tabs:** Dashboard (the app's home), Reviews, Settings. Tabs for later steps are added as each
  is built, so there's never an empty tab. Settings has General and Branding pages.
- **Dashboard** (`GET /reviews/dashboard`): period buttons (30 days, 90 days, custom dates); tiles
  for requests sent, reminders, answered with a review, response rate, and reviews collected,
  with photos, text only, verified buyers; average rating with the star breakdown; shortcuts;
  the five newest pending reviews with the Reviews tab's actions; empty states for a new store and
  for nothing pending. Imported reviews don't count as collected. Opens, clicks and sales from
  review emails come with email tracking in step 10.
- **Getting started:** five steps (colours, request timing, reviews on the product page, photo
  discount, import). Steps tick from the store's data (a colour set, the Product reviews section
  in the live theme, the discount on, an import) or when the merchant saves that page; the last two
  can be skipped. The checklist can be hidden and shown again.
- **Branding:** star colour and email button colour each "Use theme" (default) or a hex colour;
  widget font is the theme's body or heading font, so no extra font loads. Stars on every
  storefront widget and product card use `--sf-review-star` (falls back to the theme accent);
  review sections use `--sf-review-font`. Review request, reminder and thank-you emails use the
  button colour, with white or dark text by contrast. Logo upload is left for the email editor
  (step 10); emails already use the theme's logo.

### 6.8 As built: step 9

- **Email allowance:** each month the ShopsYard plan allows a number of review request emails
  (trial 10, starter 100, growth 500, scale 1000), counted in the store's time zone. The request,
  its reminder and requests sent by hand all count; reward codes and replies don't. At the limit,
  due requests are held as "Waiting for next month" and go out when the month resets or straight
  after an upgrade, oldest first. `GET /reviews/usage` feeds the meter on the Dashboard, the
  Collecting page and the order card; notices show at 80% and at the limit with "See plans". The
  plans comparison has a "Review request emails a month" row. Every feature stays on every plan.
- **Order page card** ("Review request"): one plain status line (planned, scheduled, waiting,
  sent with its reminder, reviewed or why it wasn't sent), the order's products to choose from,
  Send now (`POST /reviews/requests`, counts toward the allowance; held when it's used up),
  Cancel or Cancel reminder (`POST /reviews/requests/{id}/cancel`) and the month's usage.
- **Settings → Collecting:** the meter; review requests (days after delivery, reminder);
  publishing; reward for photos and videos (percent or a fixed amount in the store currency,
  valid days, verified buyers only); "More options" folded away: days after shipping, the
  store's own blocked words (reviews with them wait for approval) and "Ask past customers" (once,
  orders from the last 30, 60 or 90 days, `POST /reviews/requests/past-orders`).
  **Settings → Notifications** has the new-review email. Branding is now called **Look**.
- **Reviews list:** date filter (any time, 7, 30, 90 days); "With photos or video"; a media
  viewer (thumbnails with a play mark, a dialog with previous/next and arrow keys, video
  playback); **Reply privately** emails the reviewer from the store (reply-to the store's contact
  email), at most once a minute, and the card notes when. It is refused with a plain message when
  email isn't set up.
- **Video reviews:** one video per review, up to 60 seconds and 100 MB, on the email-link page and
  the product page form. The browser checks length, takes a cover frame and uploads as soon as the
  video is picked (`POST /storefront/review-videos/uploads`, then `POST /storefront/review-videos`;
  straight to storage on the hosted site), with progress and Cancel; the review then names it as
  `video_id`. The video must be this store's, new (under a day old) and not on another review.
  Storefront reviews show it with a play mark and play it in a dialog. Unused uploads are removed
  after a day.
- **"Reviews are on":** after Install the Dashboard shows one screen with what already works
  (stars on product pages and cards, when requests go out, what publishes on its own, the month's
  emails), a link to the store and "Got it". No wizard; the Getting started checklist follows.
- **Dashboard:** one "At a glance" group of four tiles (requests sent, response rate, reviews
  collected, with photos or video); the average rating stays in the Rating card beside it, with
  the meter under it. The fifth tile, sales from review emails, came with step 10 (§6.9).
- **Not in step 9:** the Emails sub-tab and editor (step 10); the Google feed switch (step 15).
- **Tests:** API `review-allowance.e2e` (limits, waiting, upgrade, reset, Send now, Cancel, past
  customers, staff only) and `review-form.e2e` (blocked words, fixed reward, private reply, date
  filter, video upload and checks); admin `reviews.spec` (Collecting, private reply, order card,
  Dashboard tiles) and `apps.spec` ("Reviews are on"); storefront `review-form.spec` (video from
  pick to playback).

### 6.9 As built: step 10

- **Six emails, one design each** (`packages/types` `REVIEW_EMAILS`, composed in
  `store-apps/reviews/api/review-emails.ts` on the shared layout). To customers: review request,
  reminder, reward code, reply to your review. To the store: new review, weekly summary. Each has
  default words with placeholders such as `{first_name}` and `{store_name}`; an empty first name
  reads "there" and an unknown placeholder is left as typed. Logo and colours come from the theme
  (Look), so there is no logo upload here.
- **Settings → Emails:** a list in two groups, "To customers" and "To you", with an "Edited" mark.
  Each email opens a simple editor: Subject, Heading, Text and Button, "Insert" chips for the
  placeholders, a few "Parts" switches (products from the order, the reward line, the shop button,
  the review text, pending reviews), a live preview (desktop or mobile, in a sandboxed frame),
  Save, Discard, "Send me a test" (to the signed-in user, at most 10 an hour, refused plainly when
  email isn't set up) and "Reset to the default words". Only words that differ from the defaults
  are stored (`emails` in the app settings). API: `GET /apps/reviews/emails`,
  `POST /apps/reviews/emails/{key}/preview`, `POST /apps/reviews/emails/{key}/test`.
- **New sends:** "Reply to your review" goes once, the first time a published review gets a
  public reply (not to unsubscribed addresses). "New review" goes to the store for each review
  (spam excluded), with **Reply** and **Publish** buttons that open that one review in the admin
  (`?review=<id>`; `&publish=1` on a pending review shows "Waiting for your approval"). The
  weekly summary goes once a week from the review cron, skipped in a quiet week.
- **Settings → Notifications:** "New reviews" and "Weekly summary" switches, and "Who gets them":
  up to five addresses (one per line); empty means the store's contact email.
- **Open and click tracking:** the request and reminder button goes through `/e/c/<token>` on the
  store's own site and the email carries a 1×1 picture at `/e/o/<token>`. The signed token names
  the request and which email; a click can only lead to that request's review page (a made-up
  token goes to the home page). An open is kept once per email; every click is kept and also
  counts as an open. Stored in `review_email_events`.
- **Dashboard:** the fifth "At a glance" tile, **Sales from review emails**: orders placed in the
  period, not cancelled or refunded, by someone who clicked a review email in the 7 days before,
  in the store currency less refunds, with "N orders within 7 days of a click". A line under the
  tiles gives the open and click rates.
- **Not in step 10:** the "Question answered" email comes with Questions (step 13). The new-review
  button says **Publish** (not "Approve") to match the admin.
- **Tests:** API `review-emails.e2e` (save and checks, tracked request email, opens, clicks and
  forged tokens, Dashboard sales, preview escaping, test send, reply email once, new-review alert,
  weekly summary once a week); admin `reviews.spec` (editor with live preview, test send, reset,
  notifications, the review link) with axe; storefront `review-requests.spec` (the tracked button
  and picture).

### 6.10 As built: step 11

- **Seven blocks** (`packages/theme-engine` `sections.ts`, all `requires_app: "reviews"`), each
  with "What to show" settings only, styled by the theme and the Look colours:
  - **Product reviews:** summary with the rating word (Excellent, Good, Poor, Very poor), star
    breakdown, photo strip, "Show first" (Most recent, Oldest, Most helpful, Photos and videos
    first, Highest rating, Lowest rating), and switches for Helpful, Verified and dates.
  - **Star rating** (unchanged from step 3).
  - **Reviews carousel:** one block with a style choice: cards, with the product, photos, videos,
    or one at a time (spotlight). Autoplay is off by default, has Pause, and stops for reduced
    motion.
  - **Customer photos:** a photo strip of up to 24, videos optional, opening a viewer with
    Previous and Next.
  - **Rating badge:** one block, three styles (line, card, ribbon), linking to the All reviews page.
  - **Review popup:** lives in the footer, so it shows on every page; comes in after a few seconds
    (3–30, default 8), stays away for the visit once closed, and never shows on cart or checkout
    (product pages only when switched on).
  - **All reviews:** a section for the "reviews" page template: every published review in the
    store with the store-wide summary, breakdown, photos and sort.
- **Helpful and Report** on every review: "Helpful" counts once per shopper (by a hash of the IP,
  60 an hour); "Report" asks why (spam, offensive, not about the product, something else) and
  thanks the shopper (20 an hour). Both are remembered in the browser. The admin list has a
  "Reported by shoppers" filter and each review shows "Reported once/N times". No shopper data is
  kept beyond the hash. API: `GET /storefront/reviews`, `POST /storefront/reviews/{id}/helpful`,
  `POST /storefront/reviews/{id}/report`; new tables `review_votes` and `review_reports`.
- **Settings › Look › Widgets:** a gallery of the seven blocks, each with a preview made from
  sample reviews (admin only), where it shows, and **Add to theme** (adds it to the live theme in
  one click: product blocks to the product page, the popup to the footer, the rest to the end of
  the home page) or "On your theme" with a link to the theme editor. **All reviews** creates the
  "Reviews" page (`/pages/reviews`, or `reviews-2` if taken) with its own page template in one
  click; the badge and storefront find it through `review_style.page`. API:
  `GET /reviews/widgets`, `POST /reviews/widgets/{key}` (themes permission).
- **Fix:** uploading a video that is already stored (the same clip again) gave the stored copy,
  which the review form then refused. A finished upload is now noted for a day, so that video can
  be used once more.
- **Not in step 11:** the Q&A tab comes with Questions (step 13) and the Highlights block with
  highlights (step 14). No per-widget colours, fonts or wording.
- **Tests:** API `review-widgets.e2e` (store list, sorts and filters, Helpful once, Report and
  the admin filter, Add to theme, the page) and `review-form.e2e` (same video uploaded twice);
  theme-engine `apps.test`; admin `reviews.spec` (gallery, Add to theme, Reported) with axe;
  storefront `review-widgets.spec` (carousel, badge to All reviews, Helpful, Report, popup).

### 6.11 As built: step 12

- **Extra questions** on Settings › Collecting (a card above "More options"; each change saves at
  once, the rest of the page keeps its Save bar). Up to 10, of three kinds:
  - **Yes or no**: "Would you recommend this product?", at most one per store. Shows as
    "Recommends this product" on the review and "80% would recommend this product" above the list.
  - **Scale of 5**: five points, each with a name (Runs small … True to size … Runs big). Shows
    as "How does it fit? True to size" on the review and, above the list, a bar marked at the
    average with the end points' names and the nearest point ("True to size").
  - **One choice**: 2–10 options ("Who is it for? Me, A gift"). Shows on the review; no summary.
- **Ready-made:** Would you recommend it?, Fit, Quality and Value for money fill the form in one
  click; "Your own question" starts blank. Each question can be required or skipped, asked about
  every product or chosen ones, turned off (answers kept, hidden from shoppers), moved up or down,
  edited (its kind stays) and deleted (with its answers; the confirmation says how many).
- **Forms:** the product page's form and the email link's page ask the product's questions after
  the review text, as buttons; required ones are checked in the browser and by the API (field
  errors `answers.<id>`, checked before any photo is stored). Rewriting through the link replaces
  the answers. Answers are stored as 1/0, 1–5 or the option's words, so later edits to the options
  don't change what people said.
- **Display:** Product reviews has a new switch, "Show answers to your extra questions (and
  “% recommend”)", on by default. The admin review card lists the answers too.
- **API:** `GET /reviews/attributes`, `POST /reviews/attributes`, `PATCH /reviews/attributes/{id}`,
  `DELETE /reviews/attributes/{id}`, `POST /reviews/attributes/order` (apps permission); the
  product reviews response gains `questions` and `summary.attributes`; each review gains `answers`.
- **Not in step 12:** the full reference's customer attributes (drop-down, free text, multiple
  choice), six display styles, filtering reviews by an answer, answers in the CSV export and
  import, and answers on reviews added by hand.
- **Tests:** API `review-attributes.e2e` (checks, limits, order, scope, required answers, both
  forms, summary, turning off, deleting); admin `reviews.spec` (the card, with axe); storefront
  `review-attributes.spec` (answering on the product page, the review and summary, with axe).

### 6.12 As built: step 13

- **Shoppers:** Product reviews gets two tabs, **Reviews (N)** and **Questions (M)** (arrow keys
  move between them; a link to `#questions` opens the Questions tab). Questions lists answered
  questions, newest answer first, five at a time with "Show more questions", each with
  "Answered by {store}". **Ask a question** opens a short form: question, name shown, and email
  (not asked when signed in; "Your email address won't be published"). After sending: "We have
  received your question. You'll get an email with the answer." A question shows only once the
  store answers it. A new switch on Product reviews, "Show the Questions tab", is on by default;
  the tab is left out when asking is off and nothing is answered yet.
- **Who may ask:** Settings › Collecting, "“Ask a question” on product pages": Off, Signed-in
  customers or Anyone (default Anyone).
- **Spam:** a hidden honeypot field (answered as if kept, nothing saved), 5 questions per address
  per product per day, the same question from the same email in a day kept once, and 20 sends per
  address per hour.
- **Admin:** a **Questions** tab between Reviews and Settings, with Pending, Answered, Hidden and
  All (with counts) and a search over question, answer, name, email and product. Pending lists
  the oldest first. Each question has **Answer** (publishes it and, the first time, emails the
  shopper), Edit answer, Hide or Show, Edit question and Delete. **Add question** publishes a
  question the store is often asked on a chosen product, with or without an answer (without one
  it waits in Pending). The new-question email opens the question on its own
  (`?question={id}`), ready to answer. The Dashboard shows "Unanswered questions (N)" under
  Pending reviews when there are any.
- **Emails:** "Question answered" to the shopper (subject "{store_name} answered your question",
  with their question, the answer and a link to the product page's Questions tab), sent once, not
  sent to unsubscribed addresses, and not counted against the plan's email allowance (it is a
  reply, like the review reply notice). "New question" to the store, with an Answer button;
  Settings › Notifications › "New questions" turns it off. Both are in the Emails editor.
- **API:** `GET /reviews/questions` (tabs, search, product, counts), `POST /reviews/questions`,
  `GET|PATCH|DELETE /reviews/questions/{id}` (answer, edit, `visibility: hidden|shown`);
  storefront `GET|POST /storefront/products/{handle}/questions`. The public answer has no email,
  customer or IP data.
- **Not in step 13:** helpful votes on questions, the question count next to the star rating,
  search inside the storefront Questions tab, Q&A in the CSV import and export, and shoppers
  answering each other.
- **Tests:** API `questions.e2e` (asking, checks, limits, honeypot, repeat, tabs and search,
  answer email once, hide and show, store-added questions, delete, who may ask, the alert switch,
  privacy, stores kept apart); admin `reviews.spec` (Dashboard card, Questions tab, add question,
  settings, with axe); storefront `questions.spec` (tabs, asking, the answer after the store
  replies, `#questions`, with axe).

### 6.13 As built: step 14

- **Highlights:** a review's menu has **Add highlight**. The dialog lists the review's sentences
  (too short, too long or already added ones can't be picked), shows a preview with the
  reviewer's name, and adds it. Up to 3 per review, 10–300 characters, and only words from the
  review itself (checked by the API; spaces and line breaks don't matter). The review card lists
  its highlights, each with a remove button.
- **Review highlights block:** in the product details, above the buy button: the newest
  highlights of the product's published reviews as short quotes with stars and, unless turned
  off, the reviewer's name. Settings: how many (1–5, default 2) and "Show the reviewer's name".
  Hidden or pending reviews' highlights don't show, nor do ones whose words the reviewer has
  since rewritten. It's in the Widgets gallery (now eight) with "Add to theme", which puts it
  above the buy button in the product template and its alternates; it isn't added on install.
- **Share image:** a review's menu has **Share image**: three looks (Light, Dark, Your colour,
  from Look › button colour), square 1080 × 1080 or wide 1920 × 1080, a live preview and
  **Download PNG**. It quotes the first highlight, else the review (shortened), with the stars,
  name, product and store name. Made in the browser; nothing is stored or uploaded.
- **Fix:** the review and question cards' dialogs now open outside the list, so they no longer
  fade with it while it reloads (found by the accessibility check).
- **API:** `POST /reviews/{id}/highlights`, `DELETE /reviews/{id}/highlights/{highlightId}`
  (both return the review); each review gains `highlights`; storefront
  `GET /storefront/products/{handle}/highlights?limit=` (public data only).
- **Not in step 14:** automatic suggestions ("opportunities"), a highlights list of its own, the
  snippet at the top of Product reviews, choosing part of a sentence, posting straight to social
  networks, and product photos in share images.
- **Tests:** API `review-highlights.e2e` (words from the review, limits, repeats, the product
  page's list, published only, rewritten reviews, removing, stores kept apart); theme engine
  `apps.test` (Add to theme places it above the buy button); admin `reviews.spec` (add, remove,
  share image sizes and download, gallery of eight, with axe); storefront
  `review-highlights.spec` (the block on the product page, with axe).

### 6.14 As built: step 15

- **Settings, final pass:** the four sub-tabs are Collecting, **Look** (now at
  `/settings/look`; old `/settings/branding` links redirect), Emails and Notifications.
- **Look:** a new card, "Reviews on your store": **Rating icon** (star, heart, paw or dot),
  **Reviewer names** (full name, first name and last initial, or initials only, with a live
  example) and **Dates** (the date, or how long ago: "today", "3 days ago"). They apply to every
  review widget. Names are shortened by the API, so a full name never reaches the storefront,
  its rich results or the Google feed when the store hides it; the admin keeps the full name.
  Icons are drawn as CSS masks from fixed shapes, so every star rating on the storefront changes
  with one setting.
- **Collecting → Google Shopping:** "Share reviews with Google" (off by default), **Match
  products by** SKU, barcode (GTIN), product ID or nothing (the product link), an optional
  **start of each ID** (e.g. `US_`) for SKUs and IDs, and the **feed address** with Copy, the
  number of reviews in it and when it last changed. The feed is Google's product review XML
  (schema 2.3) at `<store>/reviews/google-shopping.xml`: published reviews with text, written by
  shoppers (reviews the store added itself are left out), on products for sale, newest 5,000.
  Requests from review emails are marked `post_fulfillment`, others `unsolicited`. No email,
  order or customer data goes in. It answers 404 while turned off.
- **Collecting → More options → "Don't ask about these products":** up to 200 products that
  never get an automatic review request. An order with only those products is skipped and
  doesn't count toward the monthly emails; a mixed order's email asks about the rest. Send now
  from an order still asks about whatever the merchant picks.
- **375 px and accessibility:** every Reviews screen (Dashboard, Reviews, Questions and the four
  Settings pages) and the storefront's product page and All reviews page are checked at 375 px
  wide (no sideways scrolling) with axe (WCAG 2.1 AA).
- **API:** `GET /reviews/google-feed` (address, enabled, review count, last change),
  `GET /reviews/requests/excluded-products`, storefront
  `GET /storefront/reviews/google-feed.xml`; settings gain `star_icon`, `name_format`,
  `date_format`, `request_excluded_product_ids`, `google_feed_enabled`,
  `google_feed_id_source` and `google_feed_id_prefix`; the store's `review_style` gains
  `star_icon` and `date_format`.
- **Fix:** the allowance test now fills and reads the month its cron runs happen in, so it
  passes in the last week of a month too.
- **Not in step 15:** other integrations, reviewer location, widget language, per-widget
  borders and reviews-per-page settings (the theme decides those), and a product feed for
  Merchant Center (the review feed matches the merchant's own).
- **Tests:** API `review-google-feed.e2e` (off until turned on, what's included, every ID
  source, prefix checks, name formats everywhere, Look in the store identity, excluded
  products), `review-requests.e2e` (excluded products skipped, not counted), unit tests for the
  feed XML and `reviewerName`; admin `reviews.spec` (Look, Google Shopping and exclusions, every
  screen at 375 px with axe); storefront `review-look.spec` (paw icon, initials, "today", 375 px
  product and All reviews pages, the feed address).

### 6.15 Polish after step 15: what shoppers expect from reference stores

Compared with review sections on large stores (Amazon, Walmart, Klook, Nike, Etsy, Dollar Shave Club), three gaps were closed:

- **Filters:** "With photos" and "Verified buyers" chips above the list, next to the stars breakdown. They add up with a star filter, show only when at least one review qualifies (Verified buyers also needs the badge turned on), and "Show all" clears every filter. The count reads "1 review with photos, by verified buyers". API: `media=with` and `verified=true` on `GET /storefront/products/:handle/reviews` and `GET /storefront/reviews`; the summary gains `with_media` and `verified` counts (all published reviews, whatever the filters).
- **Form stars in the store's icon:** the rating picker in "Write a review" and on the review-request page uses Settings → Look's icon and colour, like every other rating.
- **Name preview:** when Look shows short names, the form says how the name will appear ("Shows as “Hamza T.”."). `review_style` on the storefront store now includes `name_format`.

Tests: API `reviews-storefront.e2e` (filters and counts), storefront `review-filters.spec` (chips, combined filters, axe, heart icon in the picker, name preview).

### 6.16 Decisions for phase 2 (defaults; product owner to confirm)

1. **Sales tile**: "Sales from review emails": orders placed within 7 days of a click in a
   review email.
2. **Request timing**: keep the built defaults (5 days after delivery, 7 days after shipping as a
   fallback, reminder after 5 days), not the reference's 14 and 2 days.
3. **Simplicity**: the rules in §6.1 and the cuts in §6.4 replace the full reference scope.
4. **Email allowance**: §6.3; plan numbers are defaults until billing ships.
5. **Highlights**: picked by the merchant from review text; no automatic suggestions in phase 2.
6. **Share images**: download only; square 1080×1080 and wide 1920×1080.
7. **Integrations**: only the Google Shopping feed in phase 2.
8. **Video limits**: 60 seconds, 100 MB, one video per review.
9. **Sample reviews**: in admin previews only, labelled; never on the storefront.

## 7. The Popups app

Signup forms that turn visitors into email subscribers. PRD: "Popups and email signup: PRD"
(approved 2026-12-25), mockups approved the same day (a 22-screen walkthrough from install
to uninstall, and four reference designs drawn in the Foundry, Noor and Bazaar themes).

### 7.1 Rules that apply to every ShopsYard app from now on

- **Shoppers see the store's theme, never ShopsYard.** Everything on the storefront takes
  the published theme's fonts, colours, button shape, corners and heading case. A form only
  picks a layout, one of the theme's colour schemes and an image. Changing the theme
  restyles every form.
- **One uniform look (top priority, see AGENTS.md).** Every app's Dashboard is built only
  from the shared parts: the app header card, the tab menu on top (active tab: orange
  underline only), `PeriodHeader`, `SetupChecklist`, `KpiStrip` (At a glance), `WeekCard`
  and `Shortcut`. A change goes into the shared part so every app gets it; never a one-off
  copy. Put a new screen side by side with an existing one and fix every difference before
  it's done.
- **Mobile from the start.** Each storefront piece has its phone design; every screen gets
  the 375 px pass.

### 7.2 Goal, templates and Start from scratch

Making a form starts with its **goal**: _Give a discount code_ (one-time code: % off, an
amount off or free shipping) or _Collect emails only_ (newsletter, no code). Any template
works with either goal: the template sets only the look, the goal sets the offer and the
words (`GET /popups/templates?goal=discount|signup`). Changing the goal later is only
changing the offer.

Nine layouts: the product owner's four references (`classic_split`, `offset_frame`,
`product_breakout`, `colour_panel`), four more (`slide_in_card`: a slide-in that shows at
40% scroll; `top_bar`: a bar at the top; `footer_form`: the footer block, no popup;
`exit_countdown`: on exit intent, with a countdown) and `blank` (Start from scratch). Each
template sets its form type and when it shows. A form is an ordered list
of **elements** (eyebrow, heading, text, image, email, first name, phone, birthday, consent,
button, decline link, divider, spacer); a template is only a preset list. The signup step
must have exactly one email field and a button. More templates are added as presets (`signupTemplates()` in `@cartforge/types`), with no
data change.

### 7.3 Data

`signup_forms` (one per form: type, status draft/on/off, design, elements, success
elements, teaser, offer, trigger, target, wait days), `form_signups` (one per email per
store: consent words, times, code, the order that used it, hashed IP; kept when the form is
deleted), `form_daily_stats` (views, closes and signups per form per day). Migration
`20261225100000_popups` only adds tables and grants `popups.manage` to owners and admins.

### 7.4 Plans: forms on at once

Making forms and collecting subscribers is unlimited. Forms turned on at once:
**Trial 1, Starter 5, Growth 10, Scale 20** (`SIGNUP_FORMS_ON_LIMIT`). Turning one more on
answers 409 `FORMS_ON_LIMIT` with what to do (turn one off or upgrade).

### 7.5 Admin API (step 1)

`/api/v1/popups/…`, only while installed: `GET dashboard`, `GET templates`,
`GET|POST forms`, `GET|PATCH|DELETE forms/:id`, `POST forms/:id/status`,
`POST forms/:id/duplicate`, `GET subscribers`, `GET subscribers.csv`. Reads need
`store.read` (subscribers: `customers.read`); changes need `popups.manage`. Settings
(welcome email, double opt-in, consent words, hide from subscribed customers, default wait,
staff digest, checklist state) go through `PATCH /apps/popups/settings`.

The Dashboard returns each At a glance metric (views, signups, signup rate, codes used,
sales from codes) with the value of the period before it and a value per day, so the tiles
show the change and a sparkline (Mobbin references: Amplitude, Plausible, Mailchimp).

Uninstall: forms stop at once; 30 days later the forms and stats are deleted. Signups stay
with the customers, since they are consent records.

### 7.6 Released

`released: true` in the catalog since steps 1 to 6 were done: every store can install Popups
from the App Store. `CARTFORGE_PREVIEW_APPS` stays for the next unreleased app.

### 7.8 Storefront API and signup (step 2)

Public, with `X-Store-Id`, 404 while the app isn't installed:

- `GET /storefront/popups/forms`: the forms that are on, with image addresses, the offer
  (never a shared code), trigger, pages, devices and the store's consent words. Not cached,
  since a signed-in customer who already gets marketing emails sees none (setting
  "hide from subscribed").
- `POST /storefront/popups/forms/:id/events` `{event: view|close}`: counted once per shopper
  per form per day (hashed IP in Redis).
- `POST /storefront/popups/forms/:id/signup`: checks what the form asks for (required name,
  phone, birthday; the consent box when there is one), stores the exact consent words, a
  hashed IP and the page. One signup per email per store: signing up again gives
  `already` and no second code. Bots (the hidden `website` field, or under 1.5 s on the
  form) get a normal answer and nothing is stored. 10 signups an hour per IP.
- Codes come from Discounts: **one-time** (`WELCOME-XXXXXXXX`, one use, once per customer,
  ends after the offer's days) or the form's **shared** code (its discount is made the
  first time, or the merchant's own discount with that code is used). Percent, an amount
  off (minimum order optional) or free shipping.
- **Double opt-in** (setting): always, never, or where it is the norm (DE, AT, CH, LU, from
  the storefront's `X-Shopper-Country`). The shopper gets a confirm link
  (`/pages/confirm-email?token=…`, signed, nothing stored) and only then marketing consent
  on the customer and the code; signing up again resends it at most once an hour.
  `POST /storefront/popups/confirm {token}` confirms; confirming twice shows the same code.
- Confirmed signups set `accepts_marketing` on the customer (made if new; empty name and
  phone filled in) and send the **welcome email** (setting) with the code and its terms.
- **Countdown**: an offer can have a real end time (`offer.ends_at`); the `countdown`
  element counts to it in days, hours, minutes and seconds, the same for every shopper, and
  the form stops showing after it. No timers that restart per visit.
- The Dashboard's codes used and sales count orders that redeemed a form's code: anyone's
  order for a one-time code, the subscriber's own for a shared one.

Migration `20261225120000_popups_signup_fields` adds nullable columns only.

### 7.9 App Store previews

Each app's listing shows a 12-second muted video that loops, recorded from the app's look on
a real-looking store, with two stills beside it (`public/apps/<key>/`: `preview.mp4`,
`poster.jpg` and the stills). Merchants who ask for less motion see the poster instead. App
Store cards use the poster. Re-record when the storefront look changes.

### 7.10 Admin screens (step 3)

Apps → Popups has four tabs: Dashboard, Forms, Subscribers, Settings.

- **Forms** lists every form with its status, views, signups and signup rate, an on/off switch
  and a menu (Edit, Turn on or off, Duplicate, Delete). Turning on past the plan limit shows
  the `FORMS_ON_LIMIT` message in place.
- **Create a form** (`forms/new`): pick the goal (discount code or emails only), then a
  template or Start from scratch. The form is made as a draft and the designer opens.
  `?layout=footer_form` preselects that template (Getting started links to it).
- **Designer** (`forms/<id>`): settings on the left (name, how it shows, layout; the signup
  and after-signup elements, reordered with arrows, words edited in the store's language,
  email field and button can't be removed; offer; look from the live theme's colour schemes,
  photo from Files or the first product's photo, phone sheet, closed-tab teaser; when it
  shows; who sees it), the preview on the right. Leaving with unsaved changes asks first.
- **Preview**: the real storefront home page in a frame, `?popup_preview=1`. The designer
  posts `{source:"cf-popups-designer", form, step, phone, consent_text}`; the storefront
  answers `{source:"cf-popups-preview", type:"ready"}` and draws the form with its own code
  and the published theme, so the preview is exactly what shoppers see. Nothing is saved or
  sent from it. Computer and Phone, Signup and After signup toggles.
- **Subscribers**: search, filter by form, code and whether it was used, marketing status,
  CSV export (`/popups/subscribers.csv`, same filters).
- **Settings**: welcome email, confirm email (where expected, always, never), daily list of
  new subscribers, consent words, hide forms from signed-in subscribers, default wait days.

### 7.11 Storefront forms (step 4)

All in `store-apps/popups/storefront/`, drawn only with theme tokens (`bg-surface`,
`text-ink`, `bg-accent`, `.sf-button`, `.sf-field`, `font-heading`, `--sf-box-radius`,
`.sf-scheme-<id>`), never ShopsYard's look.

- Popup (centred, or a bottom sheet on phones), slide-in card (bottom right), top bar, and
  the footer form, which sits in a slot above the footer on every page (no theme section
  needed). At most one popup or slide-in, one bar and one footer form at a time.
- Never on cart, checkout, orders, account or the confirm page.
- Triggers: seconds on the page, scroll percent, exit intent (pointer to the tab bar; on
  phones a quick scroll back up after reading), pages in the visit; no trigger shows at once.
  Closing waits `wait_days` (kept in localStorage `sfp:`), signing up hides the form for good.
- Escape closes; focus moves to the email field and back on close; the dialog is labelled
  by its heading. The countdown shows days, hours, minutes and seconds to the offer's end.
- After signup: the code with Copy and its use-by date, or "Check your email" when the shopper
  must confirm first; `/pages/confirm-email?token=` asks before confirming, then shows the code.
- Images: an image element or a photo layout without a chosen image uses the store's first
  product photo (`images.default`), so a new form looks finished.

### 7.12 Dashboard (step 5)

The Reviews dashboard style: greeting and 30 days, 90 days or custom; Getting started (pick a
template, set the offer, turn on a form, footer form, welcome email); **At a glance**
(`KpiStrip`, shared in `components/apps/kpi-strip.tsx`): form views, new subscribers, signup
rate (change in points), codes used and sales from codes, each with the change against the
period before and a daily chart; forms that are on, best first; new subscribers this week;
forms on now against the plan limit; shortcuts.

Reviews uses the same strip and week card (`DashboardMetric` in `/reviews/dashboard`
`metrics` and `week`): requests sent, response rate, reviews collected, with photos or video,
sales from review emails, and new reviews this week.

### 7.7 Next steps

All six steps are done. Next app: Wishlist and Back in stock.

## 8. The Wishlist and Back in stock app

Plan: the "Wishlist and Back in stock: research and development plan" doc. Steps 1 (data and
API) and 2 (storefront hearts, wishlist page, share link, one-tap Notify me) are built.

### 8.1 Released

`released: true` in the catalog since steps 1 to 5 were done (2026-12-30): every store can
install Wishlist from the App Store. `CARTFORGE_PREVIEW_APPS` stays for the next unreleased
app; the server no longer needs `wishlist` in it.

### 8.3 Emails (step 3)

`WishlistEmailsService` (`store-apps/wishlist/api/wishlist-emails.service.ts`), run by
`GET /internal/cron/wishlist` (Bearer `CRON_SECRET`): hourly on the server's scheduler, daily
on Vercel. Each run, per store with the app installed:

- **Who:** saved items of signed-in customers, and of guests who typed their email in Notify
  me, but only when that address said yes to the store's emails (`customers.accepts_marketing`)
  and isn't in `wishlist_unsubscribes`.
- **What:** price drop (today's price at least `price_drop_percent` under the price when saved),
  low stock (`low_stock_at` units or fewer left, sold out excluded), reminder (`reminder_days`
  after saving, skipped if ordered since). Each item gets each kind once
  (`price_emailed_at`, `low_emailed_at`, `reminded_at`). Sold-out items get none of these:
  back in stock covers them.
- **One email a day:** a shopper with any Wishlist email in the last 24 hours (back in stock
  included) waits. One email holds up to 4 items of one kind: price drop first, then low
  stock, then the reminder.
- **Allowance:** price drop, low stock and reminder count against `WISHLIST_EMAIL_ALLOWANCE`
  for the store's plan; at the limit, nothing more goes out and what's due waits until the 1st
  (`waiting` in the cron's answer). Back in stock is unlimited.
- **Look:** the shared email layout in the store's branding (`StoreBrand`), from the store's
  name and reply-to address; product pictures from `StoreBrand.itemImages`.
- **Links:** every email row has a random 32-hex `token`. The button goes to
  `/wishlist/t/c/<token>` and an open pixel to `/wishlist/t/o/<token>` on the store's site;
  the storefront reports them to `POST /storefront/wishlist/email-events`, which stamps
  `opened_at` / `clicked_at` and answers the product page (one-item email) or `/wishlist`.
  `/wishlist/unsubscribe/<token>` asks first (a button), then
  `POST /storefront/wishlist/unsubscribe/<token>`; the email also carries `List-Unsubscribe`.
  Unsubscribes stop these three emails, not back in stock, and are kept after an uninstall.

**Back in stock with the app** (`StockAlertsService.notifyVariant`): the app's Back in stock
switch applies; the button and an open pixel go through the tracking links; when stock is
short, `batch_per_unit` shoppers per unit are emailed, first asked first, and the next batch
waits a day. The admin's "Email waiting shoppers now" skips the switch and the wait.

### 8.6 Emails tab (admin)

Apps → Wishlist → Emails (`apps/admin/src/components/apps/wishlist/emails.tsx`), in the same
look as Reviews → Settings → Emails: both are built from
`apps/admin/src/components/apps/email-editor-parts.tsx` (the word fields with "Insert"
placeholders, and the preview).

- **Left:** the four emails (`WISHLIST_EMAILS` in `@cartforge/types`), each with its on/off
  switch (`back_in_stock_email`, `price_drop_email`, `low_stock_email`, `reminder_email`) and
  when it goes out, with the store's numbers (`price_drop_percent`, `low_stock_at`,
  `reminder_days`). **Middle:** Subject, Heading, Text and Button of the selected email; for
  Back in stock also `batch_per_unit`. **Right:** a live preview in the store's look.
- **Words:** saved in `settings.emails.<kind>` through `PATCH /apps/wishlist/settings`; only
  what differs from the default is kept, so an untouched email reads exactly as before
  (default words change to fit several items; the merchant's own words are used as written,
  with `{product}` reading "Dress and 2 more"). Placeholders: `{first_name}`, `{store}`,
  `{product}`, `{variant}`, `{item}`, `{price}`, `{was}`, `{left}`, `{count}`. Real sends
  (`wishlistEmail`, `backInStockEmail` in `wishlist-emails.ts`) and the preview use the same
  composers. Saving a change to the switches ticks the "emails" Getting started step.
- **Preview:** `POST /wishlist/emails/preview` (`{ kind, subject?, heading?, body?, button? }`,
  `APPS_MANAGE`) renders the draft with a made-up shopper and the store's newest product; never
  a real shopper's details.
- **Test:** `POST /wishlist/emails/test` sends the draft with "[Test]" in the subject to the
  signed-in staff member (10 an hour per store) and ticks the "test_email" step.

## 9. The app contract

Plan: "The app contract" (approved 2027-01-01). The store apps stop reaching into the main
system's tables and code, and use only what a third-party app could: the app API with a token,
events, storefront blocks and admin pages. Six releases: (1) tokens and the app API, (2) events,
(3) Popups on the contract, (4) Wishlist, (5) Reviews, (6) close the direct access.

### 9.1 Tokens and the app API (release 1)

- **App secret.** Each app has one, `APP_<KEY>_API_SECRET` in the server's `secrets.env`, made
  by `init` (docs/DEPLOY-SERVER.md, "App API secrets").
- **Token.** `POST /api/v1/app-api/token` with the secret as Bearer and `{ app_key, store_id }`
  gives a token (`sya_…`) for that store, only while the app is installed there and the store
  is active. It lasts an hour; the app asks again when it runs out. Each app copy can hold its
  own, so a second server never cancels the first one's. Only a SHA-256 hash is stored
  (`public.app_api_tokens`), and no app's database login can read it.
- **Scopes.** A token can do only what the app's catalog entry lists (`scopes` in
  `packages/types/src/apps.ts`; `access` says the same in words):

  | App      | Scopes                                                                                                             |
  | -------- | ------------------------------------------------------------------------------------------------------------------ |
  | Reviews  | store:read, products:read, products:write, customers:read, orders:read, discounts:write, media:write, themes:write |
  | Popups   | store:read, products:read, customers:read, customers:write, discounts:write, media:write                           |
  | Wishlist | store:read, products:read, inventory:read, customers:read, customers:write                                         |

  Release 1 serves the read scopes for the store, products, stock and customers
  (`docs/API.md`, "App API"); the write scopes get their endpoints with the app that needs them.

- **Uninstall** ends the store's tokens at once; a reinstall needs a new token. Tokens a day
  past their end are deleted by the apps cron.
- **Limits.** 600 calls a minute per app and store, and 60 token swaps, counted in Redis.
- Tests: `apps/api/test/app-api.e2e.test.ts`.

**Running cost to ShopsYard:** nothing new. One small table, a few Redis counters; no new
server or service.
