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
- Color values show a swatch. Anything typed is still accepted as is.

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

| Route                               | Returns                                     |
| ----------------------------------- | ------------------------------------------- |
| `GET /taxonomy/suggest?text=`       | up to 3 likely categories for a title       |
| `GET /taxonomy/categories?q=`       | categories whose path contains every word   |
| `GET /taxonomy/categories/:id`      | the category with its attributes and values |
| `GET /taxonomy/option-values?name=` | values the store uses for an option name    |

Products take `taxonomy_category` (an id such as `aa-1-23-9`, or `null`) on create and update.
Unknown ids are rejected with 422.
