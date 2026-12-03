# CSV import and export

Products, customers and inventory can be imported; all four (with orders) can be
exported. Buttons sit at the top of each list page in the admin.

## Import

1. **Import** → choose a CSV (up to 15 MB, 20,000 rows). Nothing is saved yet.
2. The preview shows where the file came from (Shopify, WooCommerce, ShopsYard or a
   spreadsheet), how many items it holds, how many already exist, the first rows,
   any problems by row number, and which columns were used.
3. **Update … that already exist** (off by default): on = matching items are
   overwritten, off = they're skipped. Products match by handle, customers by email,
   stock by SKU (or handle + option values).
4. **Import** runs in short steps with a progress bar, then shows added / updated /
   skipped / failed and anything to check.

### What files work

- **Shopify** exports as they are: product CSV (several rows per handle, variants,
  images, "Default Title" products), customer CSV (old and new column names) and the
  inventory CSV ("On hand (new)", one row per location — counts are added together).
- **WooCommerce** product exports: simple and variable products with their variations,
  regular/sale prices, categories, tags, image lists.
- **Any spreadsheet**: column names are matched loosely ("Name", "product name",
  "Price", "Regular price", "Qty", "Stock", "Image URL", "E-mail", "Full name",
  "Country" as a name or code…). One row per variant with a repeated title works.
- Amounts like `1,234.50`, `Rs 1,234`, `12,50 €`; UTF-8 or old Excel (Windows-1252);
  comma, semicolon or tab separated. Excel `.xlsx` files are refused with a hint to
  save as CSV.

### What happens to products

- Saved through the normal product services: handles, SKUs (a taken SKU is dropped
  with a warning), categories and collections by name (created when missing).
- Option combinations not in the file are removed; prices, compare-at, cost, barcode,
  stock tracking and "sell when out of stock" are set per variant.
- Stock counts are set only for staff allowed to adjust stock.
- Products are published last; without permission to publish, or without a price,
  they stay drafts (with a note).
- Pictures are downloaded from their links (public http(s) addresses only, up to 15 MB,
  20 seconds each). A failed picture is reported; the product is still saved.

## Export

Shopify's column layout, UTF-8 with BOM (opens correctly in Excel), formulas
neutralised. Products: one row per variant/image; customers with default address,
total spent and orders; orders one row per item (the Orders list filters apply);
inventory as Shopify's inventory file. Re-importing an export updates the same items.

## API

`POST /imports/{products|customers|inventory}/preview` (multipart `file`) →
`POST /imports/:id/start { update_existing }` → `POST /imports/:id/step` until
`status` is `done`. `GET /exports/{products|customers|orders|inventory}.csv`.
