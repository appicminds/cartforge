# Localization (plan)

Status: **planned, not built.** Today a store has one language and one `locale` (used for number,
date and currency formatting). Agreed on 17 Dec 2026: localization applies to the whole
system, and until it's built, new features keep a per-language slot for their texts (see
[LABELS.md](LABELS.md)) so nothing has to be migrated later.

## Goal

A store sells in more than one language, for example English and Arabic for the Gulf, with the
storefront, emails and checkout in the shopper's language, right-to-left where needed. The
merchant admin can be in English first and other languages later.

## Building blocks

1. **Store languages.** Settings → Languages: the default language plus extra ones
   (e.g. `ar`). Language codes are BCP 47 (`en`, `ar`, `ur`). Each Market can choose its
   default language (UAE → Arabic or English).
2. **Storefront address.** `/ar/...` paths (or `ar.domain`), with `hreflang` links and a
   language switcher in the header. The middleware picks the language from the path, else a
   cookie, else the market's default.
3. **Interface texts.** Every fixed storefront text ("Add to bag", "Size guide", "Sold out",
   checkout steps, emails) moves into message files per language, with English and Arabic
   shipped.
4. **Merchant content.** One translation model for everything the merchant writes:
   - `translations` table: store_id, resource type (`product`, `collection`, `page`, `label`,
     `menu_item`, `theme_text`…), resource id, field, language, value.
   - Or a `translations` JSON column on each table for small resources (labels already use
     this; it can be moved into the table later if needed).
   - Theme texts (section headings, announcement bar, button labels) get per-language values in
     the theme data.
   - Missing translations fall back to the default language.
5. **Right-to-left.** `dir="rtl"` on Arabic and Urdu pages, with the storefront CSS moved to
   logical properties (`ms-`/`me-`, `start`/`end`) so layouts flip correctly. Fonts per
   language (the theme already lists Arabic and Urdu families).
6. **Admin.** A "Translate" view on products, collections, pages, labels and the theme editor,
   CSV import/export of translations, and later automatic translation suggestions.
7. **Search and SEO.** Search indexes each language; URLs, titles and descriptions per language;
   sitemap per language.

## Order of work

1. Store languages and storefront paths, language switcher, `hreflang`.
2. Interface texts in message files, English + Arabic; right-to-left layout.
3. Translations for products, collections, labels and pages; fallback rules.
4. Theme texts, menus, emails.
5. Admin translate views, CSV, search and SEO per language.

## Rules for features built before then

- Store user-facing texts the merchant writes with a way to hold other languages (a
  `translations` slot), and read them through one helper that returns the default language
  for now.
- Don't hard-code texts in components where they can come from settings or message files.
- Use logical CSS properties in new storefront code.
