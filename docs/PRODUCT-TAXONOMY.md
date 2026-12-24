# Product category and option suggestions

Each product can have a **product category** from a standard list (Admin → product →
Organization → Product category). It's separate from the store's own Categories.

- The category is **suggested from the title**: "C 2845-05 Premium Black Abaya" → _Abayas &
  Jilbabs_. Merchants can also search the list ("kaftan", "perfume", "scarf").
- Under **Variants → Edit options**, the option name field suggests the category's
  attributes, Size and Color first, plus common names like Length, Material and Style.
- Option values are suggested from:
  1. values the store already uses for that option name, most used first;
  2. the category's usual values (for example, Color → Black, Beige, Navy…);
  3. built-in extras (Length → 50"–62").
- The **add field** under the values opens a checklist: tick several values at once (the
  list stays open), untick to remove one. Typing narrows the list; a typed value is added
  on Enter or when you leave the field. Anything typed is still accepted as is.
- Color values show a swatch. The list shows **Your colors** (the store's colour library)
  first, then **Standard colors**, with **Add new color** always under it.

## Colour library (Settings → Colors)

Like Shopify's colour entries, each store keeps one entry per colour name: the name, a
swatch (hex) and one or more **base colours** (Beige, Black, Blue… Rose gold, White,
Yellow). Base colours are guessed from the name ("Crimson" → Red, "Navy and white stripe"
→ Navy, White) or else from the swatch, and can be changed. Storefront search matches
them, so "red" finds a product in Crimson.

- Products keep a copy of the name and swatch on their option values. Renaming or
  recolouring an entry updates every product's colour option (and its variant titles); a
  rename that would give a product the same value twice is refused.
- Colours added on a product ("Add new color", or a value's dot) are saved to the library
  straight away. Colours a product saves with a swatch join the library if it lacks them,
  and colour values saved without a swatch take the library's (imports, API clients).
- Deleting an entry only stops it being offered; products keep their values and swatches.
- Storefront product pages show colour options as swatches on every theme. The store API
  sends each colour value's swatch: the hex picked for it, else the standard colour its name
  stands for (Black, Navy…), as the admin shows it. Options named Color, Colour or Shade, or
  linked to the taxonomy's color attribute, count as colour.

## Data

The list is Shopify's [Standard Product Taxonomy](https://github.com/Shopify/product-taxonomy)
(MIT licence, `apps/api/assets/taxonomy/LICENSE`). A compact copy (about 700 KB gzipped,
around 14,600 categories) ships in `apps/api/assets/taxonomy/taxonomy.en.json.gz`. The API
loads it on first use.

To update it, download `dist/en/categories.json` and `dist/en/attributes.json` from that repo
into one folder, then run:

```bash
node apps/api/scripts/build-taxonomy.mjs /path/to/folder
```

## API (needs `products:read`)

| Route                               | Returns                                      |
| ----------------------------------- | -------------------------------------------- |
| `GET /taxonomy/suggest?text=`       | up to 3 likely categories for a title        |
| `GET /taxonomy/categories?q=`       | categories whose path contains every word    |
| `GET /taxonomy/categories/:id`      | the category with its attributes and values  |
| `GET /taxonomy/option-values?name=` | values the store uses for an option name     |
| `GET /colors`                       | the colour library, with products using each |

`POST /colors`, `PATCH /colors/:id` and `DELETE /colors/:id` need `products:write`. A
colour is `{ name, hex: "#rrggbb", base_colors?: [...] }`; names are unique per store
(ignoring case).

Products take `taxonomy_category` (an id such as `aa-1-23-9`, or `null`) on create and update.
Unknown ids are rejected with 422.
