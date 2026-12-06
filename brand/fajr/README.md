# Fajr storefront branding

Theme settings and logo files for the Fajr store, taken from *Fajr Brand Guidelines v1.0*
(December 2026, palette option 03 "Plum & Gold").

## Apply on the server (Hostinger)

1. Hostinger → VPS → **Browser terminal**.
2. Copy `apply-fajr-theme.sh` to the server (or paste its contents into a file there), then:

   ```bash
   bash apply-fajr-theme.sh
   ```

   It finds the store `fajr-abaya`, saves a backup of its theme next to the script, and writes
   the Fajr settings as an **unpublished draft**. Shoppers see nothing yet. The logo, favicon,
   social links and page content are left as they are.
3. Admin → Online store → Themes → **Customize**: preview, upload the logo (Header section)
   and favicon from this folder, then **Publish**. **Discard changes** undoes the draft.

Set `SHOPSYARD_DIR` if the project isn't in `/opt/shopsyard`, or `HANDLE` for another store.

## Where each setting goes in the theme editor

| Editor setting                              | Value                                   | Guide             |
| ------------------------------------------- | --------------------------------------- | ----------------- |
| Colors → Brand color                        | Plum `#30111C`                          | p.16              |
| Colors → Build color schemes from the brand | **Off** (use the five schemes below)    | p.16–17           |
| Colors → Sale price and badge               | Bronze `#8E6343` (no red in the palette) | p.16, p.6 tone    |
| Typography → Heading font                   | Cormorant Garamond                      | p.21              |
| Typography → Body font                      | Montserrat                              | p.21              |
| Typography → Heading weight                 | Medium (lowest offered; CSS sets 400)   | p.22              |
| Typography → Heading letters                | As typed (sentence case)                | p.23 rule 01      |
| Layout → Space between sections             | Spacious (generous negative space)      | p.28              |
| Buttons → Corner radius / Style             | 0 px, Solid                             | square throughout |
| Product cards → Image shape                 | Tall (full-length abayas)               | p.27–28           |
| Product cards → Text alignment              | Center; vendor hidden                   |                   |
| Custom CSS                                  | see `fajr-theme-settings.json`          | p.22–23           |
| Header → Logo                               | `fajr-logo-horizontal-gold.png` on a Plum header, or `fajr-logo-stacked-plum.png` on an Ivory header | p.10–11, p.13 |
| Logo and favicon → Favicon                  | `fajr-favicon.png` (gold emblem on plum) | p.10             |

## Color schemes

| Scheme    | Background | Cards     | Text  | Secondary text | Buttons | Button text |
| --------- | ---------- | --------- | ----- | -------------- | ------- | ----------- |
| Ivory     | Ivory      | Sand      | Plum  | `#7A5238`      | Plum    | Ivory       |
| Sand      | Sand       | Ivory     | Plum  | `#7A5238`      | Plum    | Ivory       |
| Plum      | Plum       | Aubergine | Ivory | Gold           | Gold    | Plum        |
| Aubergine | Aubergine  | Plum      | Ivory | Gold           | Gold    | Plum        |
| Gold      | Gold       | Champagne | Plum  | Plum           | Plum    | Ivory       |

Every text pairing passes WCAG AA (4.5:1). The guide's Bronze `#8E6343` fails on Sand at
4.3:1 (large text only), so secondary text uses a slightly deeper bronze, `#7A5238`.
Taupe and gold are never used as text on Ivory (guide p.18).

Suggested use, following the proportion on p.17 (plum leads, ivory breathes, gold under ~1/8):
announcement bar, hero and footer on **Plum**; most sections on **Ivory**; alternating bands on
**Sand**; **Gold** only for a single highlight panel.

## Logo files

All cut from the guide's artwork with transparent backgrounds. Gold versions are for Plum or
Aubergine backgrounds only; use the plum version on light backgrounds (gold on ivory is 1.7:1).

- `fajr-logo-horizontal-gold.png`: headers and banners
- `fajr-logo-stacked-gold.png`: primary logo, hero and footer
- `fajr-logo-stacked-plum.png`: light backgrounds
- `fajr-emblem-gold.png`: small spaces, social avatar
- `fajr-favicon.png`: 512 × 512

These are raster cut-outs (about 600–1400 px). For print or very large use, ask the designer
for the original SVG files.

## Known limits

- The theme loads Cormorant and Montserrat at weights 400–700 only, so the guide's *Light*
  (300) styles render as Regular (400).
- Copy (headlines, announcement bar, product text) should follow the tone on p.6: calm,
  no exclamation marks, no "HUGE SALE".
