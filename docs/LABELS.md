# Product labels (plan)

Status: **built** (17 Dec 2026), except the items under "Still to do" at the end. Agreed with
the product owner on 17 Dec 2026.

Labels are short merchandising tags on product cards, like Ounass's "NEW", "EXCLUSIVE",
"MOST DESIRED", "NEW TO SALE" and "FURTHER REDUCTION": a small pill centred on the bottom
edge of the photo. They are separate from the **discount** ("50% OFF"), which is plain text at
the end of the price line.

## Decisions

| Question                 | Decision                                                                |
| ------------------------ | ----------------------------------------------------------------------- |
| Where labels are managed | A **Labels** page in the admin, plus a label picker on the product form |
| Wording                  | A **fixed list** the merchant manages; no free text on a product        |
| Automatic labels         | Yes: the recommended set below, each one switchable                     |
| Labels per product       | **Up to two**, in priority order                                        |
| Other languages          | Each label keeps a per-language slot now; full localization comes later |

## What merchants see

**Products → Labels** (new page):

- A list of labels: name ("Exclusive"), how it looks (neutral / soft brand tint / dark), and
  the order they rank in. The order matters when a product would get more than two.
- Default list for new stores: New, Exclusive, Most desired, Limited edition, Gift with purchase,
  Back in stock, New to sale, Further reduction, Low stock. All can be renamed, reordered,
  hidden or deleted, except that the automatic ones are switched off rather than deleted.

**Where a label comes from**, strongest first:

| Rank | Source              | Set where                                                       | Example                                        |
| ---- | ------------------- | --------------------------------------------------------------- | ---------------------------------------------- |
| 1    | **On the product**  | Product form → "Labels" (pick up to two)                        | Exclusive                                      |
| 2    | **Collection rule** | Labels page → a label → "Show on products in these collections" | Everything in _Ramadan edit_ → Limited edition |
| 3    | **Automatic**       | Labels page → switch each one on or off                         | New, New to sale                               |

A product shows its two strongest labels. A label picked on the product always wins over a rule
or an automatic one. "Hide automatic labels on this product" on the product form turns off
ranks 2 and 3 for one product.

**Automatic labels (recommended set):**

| Label             | When                                                                                          | Ends                               |
| ----------------- | --------------------------------------------------------------------------------------------- | ---------------------------------- |
| New               | Published in the last N days (default 30)                                                     | After N days                       |
| New to sale       | Joined a running sale in the last N days (default 7), from `sale_items`                       | After N days or when the sale ends |
| Further reduction | In a running sale that took the price below an earlier sale price ("current sale price" mode) | When the sale ends                 |
| Back in stock     | Went from sold out to in stock in the last N days (default 7)                                 | After N days or sold out again     |
| Low stock         | Every buyable size is at or below the low-stock threshold                                     | When restocked                     |

"Sold out" stays the card's existing sold-out state, not a label.

## How it looks (theme)

New theme settings under **Product cards**:

- **Labels:** show / hide.
- **Position:** bottom edge of the photo, centred (Ounass) or top-left corner.
- **Style:** comes from each label (neutral light grey, soft brand tint, dark); the theme sets
  the shape (square corners or pill) and letter-spacing (small caps, +10–20% tracking, per the
  Fajr brand guide).
- Same labels in search results, quick add and recommendation rails. The product page shows
  them above the title (theme setting on the product information section).

**Discount text.** The card's sale setting gets a third choice, **"In the price line"**:
`795 AED  ~~1,590 AED~~  50% OFF`, with the discount as small plain text in the muted color. Noor
switches to it. The existing "badge on the photo" and "label under the price" stay for other
themes.

## How it's built

**Data (new tables, store-scoped like the rest):**

- `labels`: id, store_id, key (`new`, `exclusive`, …; unique per store), name, style
  (`neutral` / `tint` / `dark`), position (rank), kind (`manual` / `auto`), auto settings
  (e.g. `{ days: 30 }`), enabled, `translations` (JSON: language code → text, empty for now).
- `product_labels`: product_id, label_id, position (max two per product).
- `label_collection_rules`: label_id, collection_id.
- `products.hide_auto_labels` (boolean).

**API:**

- Admin: CRUD under `/api/v1/labels`, labels on the product create/update payload, bulk
  "add/remove label" in the product list's bulk actions, and labels in CSV import/export
  (a `Labels` column with the label names).
- Storefront: every product payload (`StorefrontProduct`) gets
  `labels: { key, text, style }[]` (zero to two), **worked out on the server** so cards,
  search, quick add and the product page always agree. Automatic labels that depend on time
  (New, New to sale) are computed when the catalog is read; the storefront's catalog cache
  (`revalidate`) already refreshes often enough for day-level precision.
- `move-products.mjs` and `copy-store-design.mjs` copy labels between sites.

**Storefront:** one `ProductLabels` component used by the product card, search tiles, quick add
and the product page; theme settings as above.

**Sample data:** the Noor kit assigns labels to a few abayas (Exclusive, Most desired) and
turns on New and New to sale.

## Not in this round

- Label scheduling (show "Eid exclusive" only between dates): later, if needed.
- Labels driven by sales numbers ("Bestseller" from orders): later; for now it's a manual label
  or a collection rule on a Best sellers collection.
- Translating labels: the `translations` slot exists, but the admin shows only the store's
  language until localization lands ([LOCALIZATION.md](LOCALIZATION.md)).

## Rough size

| Part                                                  | Estimate |
| ----------------------------------------------------- | -------- |
| Database, admin API, CSV, copy scripts                | 2–3 days |
| Admin: Labels page, product form picker, bulk actions | 2 days   |
| Storefront: labels, discount-in-price-line, settings  | 1–2 days |
| Automatic labels and tests                            | 1–2 days |

## What was built

| Part              | Where                                                                                                                                                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tables            | `labels`, `product_labels`, `label_collection_rules`, `products.hide_auto_labels` (migration `20261217100000_product_labels`)                                                                                                    |
| Admin API         | `GET/POST /labels`, `GET/PUT/DELETE /labels/:id`, `PUT /labels/order`, `GET/PUT /labels/products/:productId` (`label_ids`, `hide_auto_labels`), `POST /labels/bulk` (`add`/`remove`)                                             |
| Ranking           | `apps/api/src/catalog/labels.resolve.ts`: own labels first (in their order), then rules and automatic labels by rank, at most two                                                                                                |
| Default list      | Created the first time a store opens the Labels page (or adds Noor sample content). Automatic labels start **off**, so existing stores see no change until the merchant switches them on                                         |
| Storefront        | `labels` on every product in `/storefront/products` and the product page; `ProductLabels` on cards, search tiles, quick add and the product page (title block → "Show product labels above the name")                            |
| Theme settings    | Product cards: "Show product labels", "Label position" (top left / bottom centred), "Label shape" (rounded / square), and "Sale badge position" → "In the price line". Noor: bottom centred, square, in the price line           |
| Admin             | Products → Labels (rank, style, on/off, days, collection rules), a Labels box on the product page (two pickers, "hide automatic labels", what shoppers see), and "Add label" / "Remove label" in the product list's bulk actions |
| Noor sample store | Turns on New and New to sale; Most desired on Best sellers, Exclusive on Premium abayas                                                                                                                                          |

### Added 18 Dec 2026

- **Custom colors:** a fourth style, "Custom colors", with a background and a text color
  (`bg_color`, `text_color` on `labels`; the storefront gets `bg` and `fg`).
- **Collection page → Labels:** in the Visibility box, the same searchable picker as the
  product page, saved with the collection's main Save (Discard undoes it). **+ New** creates
  a label already on this collection. Same data as the label's collection list, so both stay in sync.
  API: `GET/PUT /labels/collections/:collectionId` (`label_ids`).
- **Product page:** labels sit in the Organization box under Tags and save with the
  product's main Save (no separate Labels card or button). Discard undoes them too.
- **Searchable pickers:** the product page's labels (up to two, first picked shows first)
  and the label dialog's collections use one search-as-you-type multi-select with chips
  (`apps/admin/src/components/multi-select.tsx`) instead of two dropdowns and a tick list.

## Still to do

- A `Labels` column in CSV import/export.
- Copying labels in `move-products.mjs` and `copy-store-design.mjs`.
- Editing translations (the `translations` slot is saved but not shown; see LOCALIZATION.md).
