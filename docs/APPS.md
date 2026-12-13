# Apps

Status: **step 1 (app platform) built** (2026-12-09); **step 2 (Reviews core: tables, rating cache, moderation API and admin list) built** (2026-12-10); **step 3 (storefront display) built** (2026-12-10); **step 4 (review requests, write-a-review page, unsubscribe) built** (2026-12-11); **step 5 (product page form, spam rules, thank-you discount) built** (2026-12-11); **step 6 (CSV import and export) built** (2026-12-11); **step 7 (hardening and the full-journey test) built** (2026-12-11). **Phase 2 (steps 8–17: the rest of the design reference) planned** (2026-12-12), see section 6; **step 8 (tab bar, Dashboard, Getting started, Branding) built** (2026-12-12). Reviews are moderated in a list with inline actions rather than on a page of their own. Tasks are in [`TASKS.md`](TASKS.md) → "Apps".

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

### 6.1 App layout

The app's tab bar: **Dashboard · Reviews · Questions · Nuggets · UGC Ads · Orders · Settings**.
A tab appears only once its feature is built. Settings uses sub-tabs, as in the newer reference
("Actual app flow"): **General · Brand · Widgets · Emails · Review form · Question form ·
Collect and publish · Discounts · Integrations**. Each is a page of cards with Save, Discard
and a "Changes saved" toast. Today's General and Branding pages become General and Brand.

### 6.2 Screens, section by section

| Area                           | What we build                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Step         |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Dashboard                      | Greeting, period (30/90 days, custom). Tiles with help tooltips: requests sent, reminders, delivered, opened, clicked, answered, response rate; reviews collected, with media, text only, verified; questions received, answered, unanswered; sales from review emails; later nugget opportunities and UGC ads created. Rating card, help links, "What's new". Pending reviews and unanswered questions with select all, rating filter, sort, load more, bulk approve/archive/reject, card menu (remove verified badge, home carousel, share, download, create ad), private reply, delete confirm. Empty states. | 8 ✅, 10, 13 |
| Getting started and onboarding | Checklist (Go live and Recommended; done, skipped, all completed then hidden after a minute). First-run wizard: theme and language, brand and star colour, request template, timing, what to show on the product page (with a placement check and "Try again"), photo/video reward; optional Q&A and nugget style.                                                                                                                                                                                                                                                                                               | 8 ✅, 17     |
| Reviews list                   | Status tabs; search; filters (rating, product, source, content type, badges, date, more filters); sorts; card with media, attributes, helpful count; publish, hide, archive, delete, public reply, private reply, feature, nugget, ad, download; bulk actions; add by hand; per-product summary (rating, breakdown, attribute averages, % recommend); media viewer; export by date range; import errors; every empty state.                                                                                                                                                                                      | 9            |
| Video reviews                  | MP4/WebM/MOV, up to 60 s and 100 MB, one per review, via the video upload pipeline; poster frame; played in widgets and the viewer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 9            |
| Orders                         | Each order with its products' request status chips and dates; search, status tabs, Send now, Cancel, Go to order. Manual request: several emails, up to 5 products, editable subject.                                                                                                                                                                                                                                                                                                                                                                                                                            | 9            |
| Collect and publish            | Timing after delivery with a shipping fallback and an international delay; reminder; photo/video reminder; negative review reply (off by default); exclusions; past orders once; auto-publish threshold; blocked words; photo and video switches; new-review alerts.                                                                                                                                                                                                                                                                                                                                             | 9            |
| Discounts                      | Percentage or fixed; unique single-use or shared code; expiry; minimum order; separate photo and video rewards; which reviews qualify (form and emails, or emails only); codes for held reviews sent on approval.                                                                                                                                                                                                                                                                                                                                                                                                | 9            |
| Review and question forms      | Popup and single-page form (review link, QR code). Steps: stars with editable end labels, media (camera or gallery, file list, add more, reward nudge), title and review, attributes, name/email with consent, thank-you by case (closes after 3 s). Required fields and errors. Form styling from the theme. Question form with validation and confirmation.                                                                                                                                                                                                                                                    | 9, 13        |
| Emails and editor              | Buyer: request (5 designs), reminder, photo/video reminder, discount, discount reminder, negative review reply, private reply, question answered. Merchant: new review and new question alerts with action buttons, daily/weekly/monthly digest with week-over-week change. Library (grouped, searchable). Editor: Branding, Content (blocks, placeholders), Styling, Discount, Footer; desktop/mobile preview; test send (once a minute); reset. Opens and clicks tracked.                                                                                                                                      | 10           |
| Widgets library and widgets    | Gallery with preview, one line and "Add to theme"; sample reviews in admin previews only. Product reviews widget upgrade (six sorts, breakdown on hover, photo strip, snippet, helpful, report, store reply, Q&A tab, full theme-block settings), detail card, star rating with question count, popup, sidebar tab, nuggets, 8 carousels (style, count, source, lines, media only, auto-scroll, rating words), UGC slider, average/reputation/ribbon badges ("Verified reviews"), all reviews page in one click.                                                                                                 | 11           |
| Attributes                     | Product attributes (recommend, results scale, number, fit) and customer attributes (multiple choice, single choice, drop-down, text); question, options, style, required or skip, scope (all, products, collections), on/off, reorder, preview; averages and % recommend on the product page.                                                                                                                                                                                                                                                                                                                    | 12           |
| Q&A                            | Storefront ask form and answers; admin tabs Pending, Answered, Archived, All; filters (asked by, product, date); answer and edit, edit question, archive, unarchive, reject; add question; controls (on/off, who may ask, auto-publish, hide store name, hide helpful); answer email.                                                                                                                                                                                                                                                                                                                            | 13           |
| Nuggets                        | Opportunities by product; create by selecting text; list with filters, edit, delete, status; controls (auto-scroll 2 s, name, store name, verified badge, colours).                                                                                                                                                                                                                                                                                                                                                                                                                                              | 14           |
| UGC Ads                        | Recent 5★ reviews; templates Storyteller, Bold & Black, Timeless, Minimalist; backgrounds (solid, with review photo, with product image, overlay, upload); logo, colours, font; 1080×1080 and 1920×1080 PNG; download or email to self.                                                                                                                                                                                                                                                                                                                                                                          | 15           |
| Settings                       | General (alerts, digest day and time, recipients, email language, ratings in search), Brand (logo and six colours, fonts), Widgets (star icon, date/name format, location, language, borders, theme installation per theme), Emails (sender, reply-to, own domain, consent, blocklist). Integrations: Google Shopping feed (id source, country prefix, URL); others "Coming soon".                                                                                                                                                                                                                               | 16           |
| Mobile                         | Every screen at 375 px against the mobile frames.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 17           |

**Not built:** plans and plan banners, limits, referral programme, development store, the
"rate this app" popup, vendor help and partner-app cards. **Later:** WhatsApp and SMS requests,
AI features (Ask AI, reply voice, smart replies, AI discovery), revenue attribution by web
pixel, marketplace imports (AliExpress, Amazon, Etsy, eBay), share to social networks, and the
other integrations.

### 6.3 New data

- `review_attributes` (store, group `product|customer`, kind
  `recommend|scale|number|fit|multi|single|dropdown|text`, question, options, end labels, style,
  required, scope: all, product ids or collection ids, enabled, position) and
  `review_attribute_values` (review, attribute, value).
- `review_media.kind` gains `video` (poster, duration).
- `review_votes` (review, voter hash, helpful), `review_reports` (review, reason, reporter hash).
- `questions` (store, product, asker name, email, body, status
  `pending|answered|archived|rejected`, answer, answered by/at, added by store) and
  `question_votes`, with the same privacy rules as reviews.
- `review_nuggets` (store, review, product, text, status, position).
- `review_email_templates` (store, kind, design, JSON content and styling, updated by/at);
  defaults live in code, a row only when the merchant changes one.
- `review_email_events` (request, kind `delivered|opened|clicked`, at) for the dashboard and digest.
- `review_email_blocklist` (store, email or domain).
- `reviews` gains `discount_reminder_sent_at`, for the discount code reminder.
- Brand, widget, form, notification and discount settings go in the app's existing settings JSON.

### 6.4 Build order (phase 2)

| Step | Scope                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 8 ✅ | Tab bar, Dashboard (request and review tiles, rating, pending reviews), Getting started checklist, Brand colours and font                                                           |
| 9    | Reviews list upgrade and media viewer, video reviews, Orders tab and manual request, Collect and publish, Discounts, review form upgrade (single-page form, steps, thank-you cases) |
| 10   | Emails: 8 buyer templates, 5 request designs, the editor, merchant alerts and digests, open and click tracking, dashboard email and sales tiles                                     |
| 11   | Widgets library, product reviews widget upgrade and theme-block settings, detail card, popup, sidebar, carousels, UGC slider, badges, all reviews page                              |
| 12   | Attributes                                                                                                                                                                          |
| 13   | Q&A (storefront, admin, emails, dashboard tiles)                                                                                                                                    |
| 14   | Nuggets                                                                                                                                                                             |
| 15   | UGC Ads                                                                                                                                                                             |
| 16   | Settings sub-tabs: General, Brand (full), Widgets, Emails (sender domain, blocklist), Integrations (Google Shopping feed)                                                           |
| 17   | First-run wizard with placement check, mobile pass, full-journey tests for Q&A, video and attributes; a11y                                                                          |

Each step ends with its tests, docs and a push, as in phase 1, and can go live on its own.

### 6.5 As built: step 8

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

### 6.6 Decisions for phase 2 (defaults; product owner to confirm)

1. **Sales tile**: "Sales from review emails": orders placed within 7 days of a click in a
   review email. The reference's Retention / Conversion / Acquisition split waits for storefront
   event attribution.
2. **Request timing**: keep the built defaults (5 days after delivery, 7 days after shipping as a
   fallback, reminder after 5 days), not the reference's 14 and 2 days.
3. **Negative review reply**: built, off by default.
4. **Nugget suggestions**: rules only (5–25 words, 4–5★, no links or profanity); AI later.
5. **UGC Ads**: download or email to self; sizes 1080×1080 and 1920×1080 as in the reference.
6. **Integrations**: only the Google Shopping feed in phase 2.
7. **Video limits**: 60 seconds, 100 MB, one video per review.
8. **Settings layout**: sub-tabs from the newer reference.
9. **Sample reviews**: in admin previews only, labelled; never on the storefront.
