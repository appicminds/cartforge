# Store builder (Next 3)

**Admin → Online store** is where merchants decide how their store looks, much like Shopify's
theme editor.

## Themes

- **Theme library**: up to six themes per store. One is **live** (what shoppers see); the
  others are unpublished, for working on a new look.
- **Add a theme** from a preset:
  - **Foundry**: classic, serif headings, soft neutrals.
  - **Noor**: modest fashion. Warm stone, sand and black; Montserrat; tall product photos
    with centered names. A campaign banner with a best-sellers list beside it ("Banner with
    product list"), round collection pictures (featured and by fabric), a "Featured in"
    band, collection rows, services, reasons to buy, visit us, reviews, a two-column FAQ and
    promises. Collection pages use the centered layout: title, a two-line description
    with "Read more", then breadcrumbs, a small "Sort by" and the product count above
    the grid (Product grid section → Heading layout). Product pages: spaced capital title
    with its product code after it, price with a short note, "Paired with its sheila",
    pill sizes and lengths with a size guide link, Add to cart and Buy it now, "Speak to a
    stylist", four tabs (The piece, Size & fit, Fabric & care, Delivery & returns),
    "Complete your look" cards, reviews, a comparison table, "You may also like" /
    "Recently viewed" tabs, FAQ and promises. Comes with sample products (below).
  - **Add-ons** (Products → Add-ons, for every theme): a choice on product pages, e.g.
    Sheila: "Standard sheila" (included, the default) or "Customized sheila" (+AED 50).
    Set up once per store and shown on all products, chosen collections or chosen
    products; each product page in the admin can switch a group off (or on just there).
    The shopper picks one option per group. Two kinds of option:
    - **Extra price**: added to the item's own price (0 = included). The cart line shows
      `Sheila: Customized sheila (+AED 50.00)`.
    - **A product**: another product (e.g. "Silk sheila", with its own stock and photo) is
      added as its own cart line under the item. Its price is the product's price, or a
      price set on the option. It follows the item's quantity and goes when the item is
      removed; it can't be changed on its own. Not enough stock blocks checkout.
      Prices are always worked out by the server from the option ids the shopper sends
      (`POST /storefront/cart/lines` `addons: [optionId]`; a group left out gets its default),
      converted for the shopper's market, re-checked on every cart read (a changed price is
      shown as a notice) and copied to the order item. Old orders keep what was bought.
      The product page shows the price with the chosen add-ons. Themes show add-ons with the
      **Add-ons** block (Noor has it); a theme without the block shows them above the buy
      button. Noor's "Add sample products" creates the Sheila group for its collections.
  - **Choice (no price)** block: the older, theme-only version (options set in the block,
    saved as `properties` such as `Sheila: Standard`, no price). Still works; prefer Add-ons.
  - Product information blocks added for any theme: Badge, Steps, Contact link, Complete the
    look; options on Title (spaced style, product code after the name), Price (note),
    Variant picker (size guide link), Buy buttons (hide quantity or stock, "Buy it now") and
    Description (as a collapsible tab). New "Comparison table" section; "Related products"
    can add a "Recently viewed" tab (remembered on the shopper's device only).
  - **Bazaar**: bold fashion look with a slideshow, uppercase headings, blush and gold.
  - **Minimal**: one typeface, lots of white space, pill buttons.
- Each theme can be **customized, previewed, renamed, duplicated and published**. A theme that
  isn't live can be deleted.
- **Sample products** (Noor): "Add sample products" on the theme adds 12 collections (Best
  sellers, New in, Oud & Coffee, Black, Printed, Premium, and six fabrics: Nada, Jacquard,
  Crepe, Dantel, Satin, Linen), each with its own picture, and 51 abayas from the Noor design
  (used with the brand's permission), each with its studio photo, sizes XS–2XL × lengths
  52"–60", prices in dirhams converted to the store's currency, and three shown as sold out.
  Products are published and tagged `sample`. The campaign photo and product photos go into
  the theme's empty banner, image-with-text and column pictures.
  - It runs in steps of about 15 seconds (the admin repeats until done) and skips anything
    already there by handle, so it can be run again safely.
  - Code: `apps/api/src/online-store/sample/` (`noor-kit.ts` data); photos in `apps/api/assets/noor/`.
- **Thumbnails**: the theme library shows a picture of each theme's home page.
  - **Your changes**: a few seconds after the editor saves (and once when a theme without a
    picture is opened), the editor opens the home page at desktop width in a hidden frame,
    the storefront photographs itself there (`modern-screenshot`, theme fonts embedded, no
    editor outlines or preview bars) and the picture is uploaded with
    `PUT /themes/:id/thumbnail`. The API re-encodes it (800 px WebP) and stores it by content;
    it doesn't count as an edit. Copies of a theme keep its picture.
  - **Before any change**: the preset's picture
    (`apps/admin/public/theme-previews/<preset>.webp`). After changing a preset, run
    `node scripts/theme-thumbnails.mjs` with the local stack running to make new ones. It
    photographs every preset in a "Lumen Studio" store filled with the sample products.
- Stores that never opened Online store show Foundry. It's saved as their live theme the first
  time Online store is opened.

## The editor (Customize)

A full-screen editor with three panels:

| Left                                                               | Middle                                          | Right                             |
| ------------------------------------------------------------------ | ----------------------------------------------- | --------------------------------- |
| Sections of the page (header, page, footer), or **Theme settings** | The real store, showing the theme's saved draft | Settings for whatever is selected |

- **Pick the page to edit**:
  - Home page, Products, Collections and categories, Collections list, Cart, Search, Pages, 404.
  - The preview switches to that page, and moving around in the preview switches the list too.
- **Sections**:
  - Add, remove, drag to reorder (or use the arrows), hide or show, duplicate.
  - The page's own content (product details, product grid, cart…) is a fixed section that can't
    be removed.
- **Blocks** inside sections:
  - For example the slides of a slideshow, FAQ rows, footer columns, or the parts of the
    product information (title, price, variant picker, buy button, description, tabs…).
  - Add, reorder, hide, duplicate and remove them like sections.
- **Click to select**: clicking any part of the preview selects that section or block. The
  arrow-pointer button turns this off so links work.
- **Undo / redo**: buttons, or Ctrl/⌘+Z and Ctrl/⌘+Shift+Z. Up to 100 steps; typing in one
  field counts as one step.
- **Desktop / phone preview.**
- **Autosave**: changes save about a second after you stop. The status shows "All changes saved".
  Invalid values (a `javascript:` link, a missing image…) are highlighted and not saved.
- **Publish**: on the live theme it makes saved changes visible to shoppers. On another theme it
  makes that theme live.
- **Version history**: every publish keeps a version (the last 30). **Restore** brings one back.
  On the live theme it's published right away, so one click rolls the store back.

### Theme settings

- **Typography**: about 30 fonts, system or Google Fonts, including Urdu (Noto Nastaliq, Noto
  Naskh, Gulzar). Also text size, heading weight and letter case.
- **Layout**: page width and spacing between sections.
- **Buttons**: corner radius (up to pill shape), solid or outline.
- **Product cards**: image shape and fit, second image on hover, vendor, "Sale" badge.
- **Colors** (listed first):
  - **Brand color**: one primary color drives the store. Buttons, links, badges and highlights
    use it, and the three main color schemes are built from it:
    - **Light**: white with brand-colored buttons;
    - **Soft**: a light tint of the brand;
    - **Brand**: filled with the brand color.
  - Any brand color stays readable: text and button-text colors are adjusted until they meet
    WCAG AA (4.5:1).
  - To pick every color yourself, turn off "Build color schemes from the brand color", or edit a
    main scheme (which turns it off). Up to 8 schemes; the editor warns about low contrast.
  - Themes saved before brand colors keep their own schemes.
  - Also the sale color.
- **Logo and favicon**: the logo is set in the Header section.
- **Social media**: Instagram, Facebook, TikTok, YouTube, X and WhatsApp links, shown in the
  footer.

### Sections

| Group          | Sections                                                                                                                    |
| -------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Header         | Announcement bar (rotating messages), Popup (discount code or email signup, below), Header (logo, menu, layout, search)     |
| Footer         | Footer (store information, menu columns, text, social icons, country selector, copyright)                                   |
| Banners        | Image banner (image, mobile image, overlay, content position, heading / text / buttons), Slideshow, Text banner             |
| Products       | Featured collection, Featured products, New arrivals, Collection list, Category list, Related products (product pages)      |
| Text           | Rich text, Image with text, Multicolumn, Icons with text (e.g. "Cash on delivery"), Testimonials, Collapsible content (FAQ) |
| Media / layout | Video (YouTube or Vimeo), Spacer                                                                                            |

### Popup

**Add section → Header → Popup** (one per theme). It's in the header group, so it can show on
every page. While it's selected in the editor the preview shows it open, so every change is
visible at once; shoppers never see it in the editor's frame or the theme library picture.

- **Popup type**:
  - **Show a discount code**: the code with a Copy button and an optional button (e.g. "Shop
    now" → `/products`).
  - **Email signup**: an email box and button, a note under the form and an optional privacy
    policy link, then a thank-you message.
  - **Email signup, then show the code**: the same form; the code appears only after the
    signup. It isn't in the page beforehand: the storefront sends it back from
    `POST /api/popup/subscribe`. (It is still part of the theme, so treat it as a
    welcome code, not a secret.)
- **Layout**: image on the left, image on the right (the image is hidden on phones), or
  centered with an icon.
- **Texts**: small heading, heading and size, text, form button label, email box text,
  thank-you heading and text. `{{ store.name }}` works.
- **When to show**: after a delay (0–60 s), after scrolling half the page, or when the
  shopper is about to leave (mouse leaves the top of the window; on phones it uses the
  delay). Every page or the home page only; phones on or off; once per visit; after closing,
  not again for 1–30 days; never again after signing up (remembered on the shopper's device).
- **Style**: color scheme and how much the page behind is darkened.
- **Signups** become customers with email marketing on and the tag `popup` (existing customers
  are only opted in and tagged), through `POST /storefront/subscribe` `{ email, source: "popup" }`,
  rate limited per shopper IP like the coming-soon form.
- Create the code under **Discounts** first: the popup only shows it.

## Pages and navigation

- **Pages** (`/pages/:handle`):
  - About us, Contact, policies and so on, with templates to start from (About, Contact,
    Shipping, Returns, Privacy, Terms).
  - Hidden pages only show in theme previews.
  - Pages are listed in the sitemap.
- **Navigation**: menus with up to three levels (dropdowns in the header).
  - Items link to the home page, all products, all collections, search, a collection, category,
    product or page, or any `/path` or `https://` address.
  - Links point at items by id, so renaming a handle never breaks a menu. Items whose target is
    deleted or hidden are left out of the store.
  - The **Main menu** and **Footer menu** are created the first time Navigation is opened. The
    header and footer pick a menu in the editor.

## Safety

- Themes can only contain the registered sections and blocks. Every setting has a type:
  - hex colors, choices from a list, bounded numbers and plain text;
  - links that are a store path or `https://`;
  - images from the store's own media library;
  - YouTube or Vimeo videos.
- Rich text is cleaned against an allow-list when saved. There is no code editor and no custom
  CSS. Nothing a merchant enters is run.
- The API validates every save strictly. The storefront renders leniently: a bad value falls back
  to its default and never breaks the page.
- Draft previews use a signed token that expires after 1 hour. The storefront keeps it in a
  `SameSite=None; Secure; Partitioned` cookie so it also works inside the editor's frame when the
  store has its own domain. Previews are never cached and are marked `noindex`.
- The storefront allows framing by itself and by `ADMIN_URL` (Content-Security-Policy
  `frame-ancestors`).

## Data and API

- `themes`: name, preset, role (`live` or `unpublished`; one live per store), `data` (the
  editor's draft) and `live_data` (published).
- `theme_versions`: what each publish looked like.
- `menus`, `pages`.
- Endpoints are in `API.md` under "Store builder". Theme content is described by
  `@cartforge/theme-engine` (`SECTION_DEFS`, `GLOBAL_SETTINGS`, `validateTheme`).

## Round 2

### Custom CSS

- Every section has **Advanced → Custom CSS**. **Theme settings → Custom CSS** applies to the
  whole store.
- A section's CSS only affects that section: every selector is prefixed with the section. Use
  `:scope` for the section itself, e.g. `:scope { padding-top: 0 }`.
- `@media`, `@supports`, `@container` and `@keyframes` work.
- For safety these are refused with a message, and the CSS isn't saved:
  - `url(…)`, `image-set(…)`, `@import`, `@font-face`, `@charset`;
  - `expression(…)`, `behavior`, `-moz-binding`, `javascript:`;
  - backslash escapes and `<`;
  - unclosed braces or comments.
- At most 5,000 characters per box.

### Dynamic values

- Text, multi-line text and rich text settings can contain placeholders that are filled in for
  the page being shown. The **{ }** button next to a field inserts them.

  | Page                       | Placeholders                                                                                                                     |
  | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
  | Products                   | `{{ product.title }}`, `{{ product.vendor }}`, `{{ product.price }}`, `{{ product.compare_at_price }}`, `{{ product.category }}` |
  | Collections and categories | `{{ collection.title }}`, `{{ collection.product_count }}`                                                                       |
  | Pages                      | `{{ page.title }}`                                                                                                               |
  | Search                     | `{{ search.terms }}`                                                                                                             |
  | Blogs and blog posts       | `{{ blog.title }}`, `{{ article.title }}`, `{{ article.author }}`, `{{ article.date }}`                                          |
  | Everywhere                 | `{{ store.name }}`                                                                                                               |

- Values are plain text: they're HTML-escaped in rich text, and unknown placeholders become empty.

### Alternate templates

- Products, collections and pages can have extra layouts, e.g. **Products: bridal**.
- In the editor, use the page picker → **Create a … template** (it starts as a copy of the
  default). The trash button next to the picker deletes the template being edited.
- Choose one on a product, collection or page under **Theme template**. Only templates in the
  live theme (draft or published) can be chosen.
- A missing template falls back to the default. In the editor's preview, `?view=<name>` shows an
  alternate.
- Up to 10 per kind. Names use lowercase letters, numbers and hyphens.

### Blog

- **Online store → Blog posts**.
  - A **News** blog is created the first time you open it. **Manage blogs** adds, renames or
    deletes blogs; deleting a blog deletes its posts.
- Each post has: title, content, excerpt, featured image (from the media library), author, tags,
  a published switch with a publish date (a future date schedules it), SEO fields and a handle.
- On the store:
  - `/blogs/<blog>`: posts newest first, filter by tag, paginated;
  - `/blogs/<blog>/<post>`: the post, with JSON-LD `BlogPosting` and share links;
  - drafts and scheduled posts only show in theme previews.
- The theme has **Blogs** and **Blog posts** templates (layout, image, date, author, excerpt, tags,
  share). The **Blog posts** section shows the latest posts on any page.
- Menus can link to a blog, and blogs and posts are in the sitemap.

## Build your own

### Custom section

- **Add section → Build your own → Custom section**: a section you lay out yourself.
- **Section settings:**
  - 1–4 columns; for 2 columns the widths can be equal, 2:1 or 1:2;
  - vertical alignment, gap, width (narrow, page or full) and space above and below;
  - "On phones, show the last column first";
  - a background image with overlay, and a color scheme.
- **Blocks** (up to 30): heading (four sizes), text, image (link, rounded, max width), buttons,
  video, icon with text, product card, collection card, countdown timer, embed, divider, spacer.
- Every block has a **column**, an **alignment** and **Show on** (all screens, desktop only or
  phones only).
- The countdown counts down to a date and time. When it ends it shows a message, or hides.

### Embed section

- **Add section → Build your own → Embed**: paste a link, not embed code.
- Supported: YouTube, Vimeo, Google Maps (a place link or the "Embed a map" address), Instagram
  posts and reels, TikTok videos, Facebook pages, posts and videos, Google Forms, Typeform,
  Spotify and SoundCloud.
- The link is turned into the provider's own embed address. Anything else is refused, so a
  section can never load an arbitrary page or script.
- The same links work in the Custom section's Embed block.

### Custom code

- **Add section → Build your own → Custom code** has exactly two boxes: **Code** (HTML) and
  **CSS**. Tab indents; press Esc and then Tab to leave a box.
- **HTML without scripts** is shown on the page, cleaned against an allow-list:
  - **kept:** layout and text tags, links, images (https), `<picture>`, `<video>`, tables,
    `<details>`, simple SVG, and frames from known video and map providers;
  - **removed:** scripts, event handlers, forms, and other frames.
  - Inline `style` attributes are kept when they pass the Custom CSS check.
- **Code with scripts** (or `on…=` handlers, `javascript:`, or form fields) runs in a sandboxed
  frame on the page.
  - The frame has no access to the store's cookies, storage or page, and gets the theme's colors
    and fonts.
  - It resizes to fit its content. Links in it open the store's pages when clicked.
  - This keeps shoppers and staff safe on a shared platform where the admin and the stores can be
    on one address.
- **CSS**:
  - scoped to the section (`:scope` is the section itself) when the HTML is on the page, and
    unscoped inside the frame;
  - `url(https://…)` images and `@font-face` fonts are allowed;
  - `@import`, `http:` links, `javascript:`, escapes and `<` are refused;
  - up to 20,000 characters, and 50,000 for the code.

### Saved sections

- Select a section and click the **bookmark** button (Save section to reuse), then give it a name.
- **Add section → Saved sections** adds a copy to any page, in any theme.
- Copies are independent: editing one doesn't change the others or the saved version.
- Up to 50 saved sections. A saved section is checked like a theme save: header, footer and a
  page's main section can't be saved.
- Delete a saved section with the trash icon in Add section.

## Foundry product page

Foundry's product page follows the Silsila Studio design (Figma "Botanical Check Border").
Themes added before this keep their old layout: in the editor, choose **Page to edit → Product**
and click **Use Foundry's latest layout** under the sections (Undo works until you save).

Photos (Product information → Photos):

- **Large thumbnails** with the photo's description on each, e.g. "Neckline" (the photo's alt text).
- A **badge** for chosen tags (e.g. "Bestseller"), the **discount** (−55%) and a **caption** from a
  tag starting with `caption:` (e.g. `caption:Model is 5'6" and wears size S`).

Blocks:

| Block                    | Shows                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product highlights       | Labels from tags starting with `spec:` (`spec:Cotton cambric` → "Cotton cambric")                                                                       |
| Price → show savings     | "You save Rs. 3,300 (55%)" on sale items                                                                                                                |
| Variant picker           | Colour swatches (common colour names, else the variant's photo), a note beside Size, the size guide beside Size, sold-out sizes dashed                  |
| Stock and back-in-stock  | "Only 9 left in size S" (stock tracked, 10 or fewer) and "XL sold out — Notify me when it's back" (email saved, sent once on restock)                   |
| Offer                    | A live automatic discount that includes the product, e.g. "Buy any 2, save an extra Rs. 500"; the button adds another or opens a link. Hidden when none |
| Delivery estimate        | "Order today, delivered by Tue, 2 Dec anywhere in Pakistan" from the cheapest shipping rate's days; delivery price and a bar towards free delivery      |
| Quantity and buy button  | Layout "Buy it now first, large": "Buy it now · Cash on Delivery" with the price and a note, then quantity and Add to cart                              |
| WhatsApp chat            | A link to the store's WhatsApp number (Settings → General) with a first message                                                                         |
| Feature tile             | Icon, title and text; tiles next to each other are shown two to a row                                                                                   |
| Description, Collapsible | "Open at first" option; + / − markers                                                                                                                   |

Back-in-stock requests are listed under **Inventory → Back in stock requests**. The email goes out
when stock is added in Inventory, or within a few minutes when shoppers visit (for other changes).
The reviews in the design (stars, rating bars, customer photos) will come with a reviews app.

## Mobile shopping (every theme, on by default)

Added for modest-fashion stores on Noor, but each is a theme setting that every store gets and
can switch off in Customize.

- **Header** (Header section → Phone layout): menu | logo in the middle | search | bag. The
  account link moves into the menu. "Menu, logo, account and bag" keeps the older layout.
- **Live search** (Header → Suggest products while typing): the search icon opens a full-screen
  search; the desktop field drops down suggestions. Each shows photo, name, price (sale price,
  struck-out price and −%) and "See all N results"; an empty state suggests colours and
  fabrics. `GET /api/search?q=` on the storefront. The API's product search now matches every
  word against the name, vendor, tags, option values (colours), categories and collections, with
  name matches first.
- **Product cards** (Theme settings → Product cards): the sale badge shows the discount
  (−20%) or "Sale"; "Quick add to bag" puts a bag button on each card that opens a bottom
  sheet. Nothing is pre-selected: the shopper must pick a size (and every other option) before
  adding.
- **Product page** (Product information section):
  - Photos: swipe between them on phones, with a counter (2 / 5) and dots; tap to open them
    full screen, with pinch, double-tap and drag to zoom. Gestures there never scroll the page.
  - Buy bar: once the buy buttons scroll out of view, Add to cart and Buy it now sit side by
    side at the bottom of the screen (no quantity).
  - WhatsApp banner at the top, linking to the store's WhatsApp number (Settings → General);
    hidden until a number is set. Its text is editable.
- **Checkout on phones**: the order summary folds into a bar at the top ("Show order summary ·
  total"); each line shows its options by name (Size: M · Length: 56"), add-ons, quantity and
  the struck-out price when on sale. No sideways scrolling.
- **Search engines** (Theme settings → Search engines): home page title and description, and
  the Google Search Console verification code (the HTML-tag method; pasting the whole tag
  works). Collection and category pages after the first get "– page N" titles; products,
  collections and categories without a description get one made from their own details;
  product photos without alt text use the product name; product structured data adds
  condition and category.
- **Apple Pay**: Stripe's hosted checkout already offers it on supported devices once it's on
  in the Stripe dashboard. A button on the product page itself (Stripe's Express Checkout
  Element) is not built yet.

## Coming soon (under construction)

**Settings → Coming soon** closes the store to shoppers while it's being set up:

- **On/off, opening date, password.** Stored on the store (`coming_soon`, `launch_at`,
  `coming_soon_password`); `PUT /store/coming-soon`. Turning it on or off reaches shoppers within a
  minute (the storefront caches the store lookup for 60 s).
- **What shoppers see.** Every page is rewritten to `/coming-soon` (`noindex`, not cached): logo, small
  heading, heading, text, a countdown to the opening date, "Notify me" email signup, social links and
  WhatsApp, and "Have a password?" when a password is set. The store's header and footer are hidden.
- **Look.** Customize → Theme settings → **Coming soon page**: layout, image, texts, and which parts
  show. Colours and fonts are the theme's. Layouts: **product photos around the text** (the default:
  up to 8 of the store's product photos float around the edges on wide screens, 3 fan out above the
  heading on phones; text only when the store has fewer than 3 photos), **image beside the text**,
  **text over a full-screen image** (both fall back to the collage without an image), and **text
  only**. Every layout has a top bar (logo, "Opens <date>") and a bottom bar (copyright, password),
  countdown tiles, a one-line email field with the button inside, and a "You're on the list"
  confirmation.
- **Who still sees the store.** People with the password (a 30-day pass in the `cf_access` cookie;
  changing the password ends old passes), staff through **Open the store past the page** (a 7-day
  link, `?access=`), and the theme editor and theme preview links. A bar at the top reminds them the
  page is on.
- **Signups** become customers with email marketing on and the tag `coming-soon` (existing customers
  are only opted in). Password guesses and signups are rate limited per shopper IP.
- Still open while closed: `/robots.txt`, product images (`/api/v1/media/files/…`) and the page's
  own form endpoints (`/api/coming-soon/unlock`, `/api/coming-soon/subscribe`).

## Not yet

- Translations (with a Markets language setting).
- App blocks (needs the developer platform).
- Metafields as dynamic sources.
