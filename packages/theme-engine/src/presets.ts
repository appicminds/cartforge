import { addReviewsToTheme } from "./apps";
import { defaults } from "./fields";
import { SECTIONS, TEMPLATE_KEYS, type TemplateKey } from "./sections";
import { GLOBAL_FIELDS, type ColorScheme } from "./settings";
import { validateTheme, type SectionInstance, type ThemeData } from "./theme";

/**
 * Ready-made starting points. Each is a complete theme the merchant then
 * changes freely in the editor.
 */
export interface Preset {
  key: string;
  name: string;
  description: string;
  build: () => ThemeData;
}

type BlockSpec = [type: string, settings?: Record<string, unknown>];

/** A section with fixed ids (presets are deterministic). */
function sec(
  type: string,
  id: string,
  settings: Record<string, unknown> = {},
  blocks?: BlockSpec[],
): SectionInstance {
  const def = SECTIONS[type]!;
  const list: BlockSpec[] =
    blocks ?? (def.preset?.blocks ?? []).map((b) => [b.type, b.settings] as BlockSpec);
  return {
    id,
    type,
    settings: { ...defaults(def.settings), ...(def.preset?.settings ?? {}), ...settings },
    blocks: list.map(([bt, bs], i) => {
      const bdef = def.blocks!.find((b) => b.type === bt)!;
      return {
        id: `${bt.replace(/_/g, "-")}-${i + 1}`,
        type: bt,
        settings: { ...defaults(bdef.settings), ...(bs ?? {}) },
      };
    }),
  };
}

function theme(
  settings: Record<string, unknown>,
  color_schemes: ColorScheme[],
  header: SectionInstance[],
  footer: SectionInstance[],
  templates: Partial<Record<TemplateKey, SectionInstance[]>>,
): ThemeData {
  const raw = {
    schema: 2,
    settings: { ...defaults(GLOBAL_FIELDS), ...settings },
    color_schemes,
    groups: { header, footer },
    templates: Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, templates[k] ?? []])),
  };
  // Fills in each template's main section and normalizes everything.
  return validateTheme(raw, false).theme;
}

const standardPages = (scheme = "scheme-1"): Partial<Record<TemplateKey, SectionInstance[]>> => ({
  product: [
    sec("main_product", "main", { color_scheme: scheme }),
    sec("product_recommendations", "related", { color_scheme: scheme }),
  ],
  collection: [sec("main_collection", "main", { color_scheme: scheme })],
  list_collections: [sec("main_list_collections", "main", { color_scheme: scheme })],
  cart: [sec("main_cart", "main", { color_scheme: scheme })],
  search: [sec("main_search", "main", { color_scheme: scheme })],
  page: [sec("main_page", "main", { color_scheme: scheme })],
  not_found: [sec("main_404", "main", { color_scheme: scheme })],
});

/** Noor's abayas are sized by length in inches (shoulder to floor). */
const NOOR_SIZE_CHART = [
  "Size | Your height | Shoulder to floor",
  '52" | 4\'10" – 5\'0" | 52 in · 132 cm',
  '54" | 5\'0" – 5\'2" | 54 in · 137 cm',
  '56" | 5\'2" – 5\'4" | 56 in · 142 cm',
  '58" | 5\'4" – 5\'6" | 58 in · 147 cm',
  '60" | 5\'6" – 5\'8" | 60 in · 152 cm',
].join("\n");

/** Foundry's product page: photos with labels, offer, delivery date, cash on delivery first. */
const foundryProduct = (): SectionInstance[] => [
  sec(
    "main_product",
    "main",
    {
      thumbnails: "large",
      thumbnail_labels: true,
      sale_badge: true,
      badge_tags: "Bestseller, New",
      caption: true,
    },
    [
      ["title"],
      ["highlights", { prefix: "spec:" }],
      ["price", { show_savings: true }],
      [
        "variant_picker",
        {
          swatches: true,
          size_guide_label: "Size guide",
          size_guide_link: "/pages/size-guide",
        },
      ],
      ["stock", { low_stock: 10, notify: true }],
      ["addons", {}],
      ["offer", { text: "Discount applies in cart.", button_label: "Add another" }],
      ["delivery", { days: 4, skip_sundays: true, free_bar: true }],
      [
        "buy_buttons",
        {
          show_quantity: true,
          show_stock: false,
          show_buy_now: true,
          layout: "buy_now_first",
          buy_now_label: "Buy it now · Cash on Delivery",
          buy_now_note: "pay when it arrives",
        },
      ],
      ["whatsapp", {}],
      ["feature", { icon: "cash", title: "Cash on delivery", text: "Pay when your order arrives" }],
      [
        "feature",
        { icon: "box", title: "Careful packing", text: "Wrapped and checked before it ships" },
      ],
      ["feature", { icon: "return", title: "Easy exchange", text: "Swap the size or colour" }],
      [
        "feature",
        { icon: "lock", title: "Secure checkout", text: "Cards, wallets and bank transfer" },
      ],
      ["description", { collapsible: true, open: true, heading: "Product details" }],
      [
        "collapsible",
        {
          heading: "Fabric & care",
          content: "<p>Gentle wash in cold water, inside out. Iron on low heat. Don't bleach.</p>",
        },
      ],
      [
        "collapsible",
        {
          heading: "Delivery",
          content:
            "<p>Orders are packed within a working day and delivered in 2–5 working days. You'll get a tracking link by email.</p>",
        },
      ],
      [
        "collapsible",
        {
          heading: "Returns & exchange",
          content:
            "<p>Unworn items with their tags can be exchanged for another size or colour. Contact us to arrange it.</p>",
        },
      ],
    ],
  ),
  sec("product_recommendations", "related", { columns: 4 }),
];

export const PRESETS: Preset[] = [
  {
    key: "foundry",
    name: "Foundry",
    description: "Classic and calm: serif headings, soft neutrals, deep green accents.",
    build: () =>
      theme(
        {
          primary_color: "#1f3a33",
          heading_font: "serif",
          body_font: "sans",
          button_radius: 6,
          card_show_vendor: true,
        },
        [
          {
            id: "scheme-1",
            name: "Light",
            background: "#ffffff",
            surface: "#f6f5f2",
            text: "#1c1b19",
            muted: "#5f5c57",
            accent: "#1f3a33",
            accent_text: "#ffffff",
            border: "#e3e0da",
          },
          {
            id: "scheme-2",
            name: "Soft",
            background: "#f6f5f2",
            surface: "#ffffff",
            text: "#1c1b19",
            muted: "#5a5752",
            accent: "#1f3a33",
            accent_text: "#ffffff",
            border: "#e3e0da",
          },
          {
            id: "scheme-3",
            name: "Deep green",
            background: "#1f3a33",
            surface: "#2a4a42",
            text: "#ffffff",
            muted: "#d5e0dc",
            accent: "#ffffff",
            accent_text: "#1f3a33",
            border: "#3c5c54",
          },
        ],
        [sec("announcement_bar", "announcement", {}, []), sec("header", "header")],
        [sec("footer", "footer")],
        {
          home: [
            sec("hero", "hero", {
              subheading: "Well-made goods for everyday use, chosen with care.",
              button_label: "Shop all products",
            }),
            sec("featured_collection", "featured", { limit: 4 }),
            sec("category_list", "categories"),
            sec("new_arrivals", "new", { limit: 8 }),
          ],
          ...standardPages(),
          product: foundryProduct(),
        },
      ),
  },
  {
    key: "noor",
    name: "Noor",
    description:
      "Modest fashion: warm stone and black, a banner with best sellers, round collection pictures and tall product photos.",
    build: () =>
      theme(
        {
          primary_color: "#0b0b0b",
          // Its own warm stone, sand and black palette.
          auto_schemes: false,
          // Sale prices and labels in a quiet copper, never a loud red.
          sale_color: "#8c5539",
          sale_badge_tone: "soft",
          card_sale_badge_position: "inline",
          card_label_position: "bottom",
          label_shape: "square",
          // Brand typography: Cormorant Garamond headlines, Montserrat Light for text.
          heading_font: "cormorant",
          body_font: "montserrat",
          heading_weight: "400",
          body_weight: "300",
          heading_case: "normal",
          button_radius: 40,
          card_image_ratio: "tall",
          card_text_align: "center",
          card_second_image: true,
          max_width: 1440,
          checkout_trust: "Secure checkout · 7-day exchanges and returns",
          cart_type: "drawer",
        },
        [
          {
            id: "scheme-1",
            name: "Stone",
            background: "#f0eee9",
            surface: "#e7e4e1",
            text: "#0b0b0b",
            muted: "#55504a",
            accent: "#0b0b0b",
            accent_text: "#ffffff",
            border: "#dcd7cc",
          },
          {
            id: "scheme-2",
            name: "Sand",
            background: "#e7e4e1",
            surface: "#f0eee9",
            text: "#0b0b0b",
            muted: "#55504a",
            accent: "#0b0b0b",
            accent_text: "#ffffff",
            border: "#d6d1c8",
          },
          {
            id: "scheme-3",
            name: "Black",
            background: "#0b0b0b",
            surface: "#1c1b19",
            text: "#ffffff",
            muted: "#cfc8bc",
            accent: "#ffffff",
            accent_text: "#0b0b0b",
            border: "#38332c",
          },
        ],
        [
          sec("announcement_bar", "announcement", { color_scheme: "scheme-3" }, [
            ["announcement", { text: "Made to your size and length, at no extra cost" }],
            [
              "announcement",
              { text: "New in: the Oud & Coffee collection", link: "/collections/oud-and-coffee" },
            ],
            ["announcement", { text: "Every abaya comes with a matching sheila" }],
          ]),
          sec("header", "header", {
            layout: "center",
            search_popular_heading: "Popular searches",
            search_popular: [
              "black-abayas",
              "premium-abayas",
              "dantel-abayas",
              "printed-abayas",
              "oud-and-coffee",
            ],
            search_new_heading: "New in",
            search_new_collection: "new-in",
          }),
        ],
        [
          sec("footer", "footer", { color_scheme: "scheme-3" }, [
            [
              "brand",
              {
                text: "<p>Abayas cut, stitched and finished in our own studio, made to your size and length. Every abaya comes with a matching sheila.</p>",
              },
            ],
            ["menu", { heading: "Shop", menu: "main-menu" }],
            ["menu", { heading: "Help", menu: "footer" }],
          ]),
        ],
        {
          home: [
            sec("hero_products", "hero", {
              button_label: "",
              button_link: "/collections/oud-and-coffee",
              list_heading: "Best sellers",
              collection: "best-sellers",
              limit: 12,
              height: "large",
            }),
            sec("featured_collection", "oud-and-coffee", {
              heading: "Oud & Coffee Collection",
              collection: "oud-and-coffee",
              limit: 8,
              columns: 4,
              view_all_label: "Browse",
            }),
            sec("collection_list", "featured", {
              heading: "Explore our featured abaya collection",
              collections: [
                "new-in",
                "black-abayas",
                "printed-abayas",
                "premium-abayas",
                "best-sellers",
                "oud-and-coffee",
              ],
              columns: 6,
              image_ratio: "circle",
            }),
            sec("rich_text", "featured-in", { color_scheme: "scheme-2", width: "wide" }, [
              ["heading", { heading: "Featured in", size: "small" }],
              [
                "text",
                {
                  text: "<p><em>“Elegant abayas that bring together tradition and modern style, each one made to measure in the studio.”</em></p><p>— Style Weekly</p>",
                },
              ],
            ]),
            sec("collection_list", "fabrics", {
              heading: "Explore our abaya collection by fabric",
              collections: [
                "nada-abayas",
                "jacquard-abayas",
                "crepe-abayas",
                "dantel-abayas",
                "satin-abayas",
                "linen-abayas",
              ],
              columns: 6,
              image_ratio: "circle",
            }),
            ...(
              [
                ["new-in", "New in", "new-in"],
                ["premium", "Premium abayas", "premium-abayas"],
                ["printed", "Printed abayas", "printed-abayas"],
                ["dantel", "Dantel abayas", "dantel-abayas"],
                ["black", "Black abayas", "black-abayas"],
              ] as const
            ).map(([id, title, handle]) =>
              sec("featured_collection", id, {
                heading: title,
                collection: handle,
                limit: 8,
                columns: 4,
                view_all_label: "Shop now",
              }),
            ),
            sec("rich_text", "about", { width: "wide" }, [
              ["heading", { heading: "Abayas, made for you", size: "small" }],
              [
                "text",
                {
                  text: "<p>From everyday nada to hand-finished dantel lace and Turkish cupro, every abaya in our studio is cut to your size and length and paired with a matching sheila. Browse new arrivals, timeless black abayas and printed pieces for every day, then tell us your measurements: we'll make the rest.</p>",
                },
              ],
            ]),
            sec("image_with_text", "story", { image_position: "left", color_scheme: "scheme-2" }, [
              ["heading", { heading: "Explore our abaya collection", size: "medium" }],
              [
                "text",
                {
                  text: "<p>Every abaya is sized in inches, from 52 to 60, measured from shoulder to floor. Pockets, side zips and nursing-friendly buttons can be added on request.</p>",
                },
              ],
              ["buttons", { label: "Shop all abayas", link: "/products" }],
            ]),
            sec(
              "multicolumn",
              "services",
              { heading: "", columns: 3, image_ratio: "portrait", alignment: "center" },
              [
                [
                  "column",
                  {
                    title: "Ready to wear",
                    text: "<p>In stock and shipped in 1–2 working days.</p>",
                    link_label: "Shop now",
                    link: "/collections/new-in",
                  },
                ],
                [
                  "column",
                  {
                    title: "Made to measure",
                    text: "<p>Your size, your length, ready in 10–12 days.</p>",
                    link_label: "Shop now",
                    link: "/products",
                  },
                ],
                [
                  "column",
                  {
                    title: "Size guide",
                    text: "<p>How to measure, step by step.</p>",
                    link_label: "Read the guide",
                    link: "/pages/size-guide",
                  },
                ],
              ],
            ),
            sec(
              "trust_badges",
              "why-us",
              { heading: "Why choose us", layout: "grid", color_scheme: "scheme-1" },
              [
                [
                  "item",
                  {
                    icon: "tag",
                    title: "Fair prices",
                    text: "Occasion pieces without the occasion markup",
                  },
                ],
                [
                  "item",
                  {
                    icon: "sparkle",
                    title: "Variety of styles",
                    text: "Black, printed, lace, velvet and more",
                  },
                ],
                [
                  "item",
                  {
                    icon: "star",
                    title: "Premium fabrics",
                    text: "Nada, cupro, dantel, satin and jacquard",
                  },
                ],
                [
                  "item",
                  { icon: "truck", title: "Free delivery", text: "On orders over a set amount" },
                ],
                [
                  "item",
                  {
                    icon: "return",
                    title: "Easy exchanges",
                    text: "Ready-to-wear pieces within 7 days",
                  },
                ],
                [
                  "item",
                  { icon: "chat", title: "Help online", text: "Ask us about sizes and fabrics" },
                ],
                [
                  "item",
                  {
                    icon: "card",
                    title: "Flexible payment",
                    text: "Card, wallet or cash on delivery",
                  },
                ],
                [
                  "item",
                  {
                    icon: "leaf",
                    title: "Made to order",
                    text: "Less waste: we make what you order",
                  },
                ],
                [
                  "item",
                  {
                    icon: "heart",
                    title: "Giving back",
                    text: "A share of every order goes to charity",
                  },
                ],
              ],
            ),
            sec("image_with_text", "visit", { image_position: "right" }, [
              ["heading", { heading: "Visit our studio", size: "medium" }],
              [
                "text",
                {
                  text: "<p>Try abayas on, feel the fabrics and get measured by our tailors.</p><p><strong>Open every day</strong><br>11 am – 10 pm</p>",
                },
              ],
              ["buttons", { label: "Need help? Contact us", link: "/pages/contact" }],
            ]),
            sec("testimonials", "reviews", { heading: "Loved by our customers", columns: 3 }, [
              [
                "quote",
                {
                  quote: "The fit is perfect at my length, and the sheila matches beautifully.",
                  author: "Mariam A.",
                  detail: "Dubai",
                  rating: 5,
                },
              ],
              [
                "quote",
                {
                  quote: "Beautiful lace work and very neat stitching. My third order this year.",
                  author: "Fatima S.",
                  detail: "Abu Dhabi",
                  rating: 5,
                },
              ],
              [
                "quote",
                {
                  quote:
                    "Ordered a made-to-measure abaya for my mother and it arrived exactly right.",
                  author: "Zainab H.",
                  detail: "Sharjah",
                  rating: 5,
                },
              ],
            ]),
            sec("faq", "faq", { heading: "Frequently asked questions", columns: "2" }, [
              [
                "row",
                {
                  question: "Does every abaya come with a sheila?",
                  answer:
                    "<p>Yes. Each abaya comes with a matching sheila in the same or a coordinating fabric.</p>",
                },
              ],
              [
                "row",
                {
                  question: "How do I choose my size?",
                  answer:
                    "<p>Our sizes are in inches: measure from the top of your shoulder to the floor, without shoes, and choose the closest size. Most customers choose between 54 and 58 inches. The size guide on every product has the full chart.</p>",
                },
              ],
              [
                "row",
                {
                  question: "How long do made-to-measure orders take?",
                  answer:
                    "<p>Made-to-measure abayas are ready in 10–12 working days. Ready-to-wear pieces ship in 1–2 working days.</p>",
                },
              ],
              [
                "row",
                {
                  question: "Can I exchange my order?",
                  answer:
                    "<p>Ready-to-wear pieces can be exchanged within 7 days if unworn and with tags. Made-to-measure pieces can't be exchanged.</p>",
                },
              ],
              [
                "row",
                {
                  question: "Which fabrics do you use?",
                  answer:
                    "<p>Nada, crepe, Turkish cupro, satin, jacquard, dantel lace and velvet, chosen for comfort and drape.</p>",
                },
              ],
              [
                "row",
                {
                  question: "How do I care for my abaya?",
                  answer:
                    "<p>Dry clean, or hand wash cold and hang to dry. Iron on low heat, inside out.</p>",
                },
              ],
            ]),
            sec("trust_badges", "promises", { color_scheme: "scheme-2" }, [
              [
                "item",
                { icon: "truck", title: "Free shipping", text: "On orders over a set amount" },
              ],
              [
                "item",
                {
                  icon: "shield",
                  title: "Quality guarantee",
                  text: "Premium fabrics, checked by hand",
                },
              ],
              [
                "item",
                {
                  icon: "sparkle",
                  title: "Hand-finished",
                  text: "Every piece pressed and finished in the studio",
                },
              ],
            ]),
          ],
          ...standardPages(),
          collection: [sec("main_collection", "main", { layout: "centered" })],
          product: [
            sec("main_product", "main", { show_breadcrumbs: false }, [
              ["title", { style: "spaced", split_code: true }],
              [
                "price",
                {
                  price_match: true,
                  price_match_label: "We offer price match",
                  price_match_text:
                    "<p>Seen this abaya for less at another authorised UAE retailer? We'll match the price.</p><ul><li>Send us a link or a photo of the lower price, before or within 7 days of your order.</li><li>The item must be the same style, fabric and size, in stock and sold in the UAE.</li><li>Excludes marketplace sellers, clearance, bundle and member-only prices.</li></ul><p>Speak to a stylist and we'll take care of it.</p>",
                },
              ],
              ["icon_text", { icon: "gift", text: "Paired with its sheila" }],
              [
                "variant_picker",
                {
                  size_guide_label: "Size guide",
                  size_guide_link: "/pages/size-guide",
                  size_guide_popup: true,
                  size_guide_heading: "Size guide",
                  size_guide_chart: NOOR_SIZE_CHART,
                  size_guide_text:
                    "<p><strong>How to measure:</strong> stand straight without shoes and measure from the top of your shoulder, beside the neck, down to the floor. Choose the size closest to that length.</p><p>Wearing heels? Add 1 to 2 inches. Between sizes? Choose the longer one: we can take it up for you.</p>",
                },
              ],
              ["addons", {}],
              ["buy_buttons", { show_quantity: false, show_stock: false, show_buy_now: true }],
              ["contact", { label: "Speak to a stylist", link: "/pages/contact", icon: "chat" }],
              ["description", { collapsible: true, heading: "The piece" }],
              [
                "collapsible",
                {
                  heading: "Size & fit",
                  content:
                    "<p>Relaxed fit with an open front. Sizes are in inches: the length from your shoulder to the floor, without shoes. See the size guide, or speak to us and we'll help you choose.</p>",
                },
              ],
              [
                "collapsible",
                {
                  heading: "Fabric & care",
                  content:
                    "<p>Dry clean, or hand wash cold and hang to dry. Iron on low heat, inside out.</p>",
                },
              ],
              [
                "collapsible",
                {
                  heading: "Delivery & returns",
                  content:
                    "<p>Made-to-measure pieces are ready in 10–12 working days. Ready-to-wear pieces ship in 1–2 working days and can be exchanged within 7 days if unworn.</p>",
                },
              ],
              [
                "complementary",
                {
                  heading: "Complete your look",
                  products: [
                    "c-2510-139-pistachio-dust-lace-abaya",
                    "c-2555-02-dark-orange-stripe-printed-abaya",
                    "c-2595-black-embroidered-flowers-abaya",
                  ],
                },
              ],
            ]),
            sec("testimonials", "reviews", { heading: "Loved by our customers", columns: 3 }, [
              [
                "quote",
                {
                  quote: "The fit is perfect at my length, and the sheila matches beautifully.",
                  author: "Mariam A.",
                  detail: "Dubai",
                  rating: 5,
                },
              ],
              [
                "quote",
                {
                  quote: "Beautiful lace work and very neat stitching. My third order this year.",
                  author: "Fatima S.",
                  detail: "Abu Dhabi",
                  rating: 5,
                },
              ],
              [
                "quote",
                {
                  quote:
                    "Ordered a made-to-measure abaya for my mother and it arrived exactly right.",
                  author: "Zainab H.",
                  detail: "Sharjah",
                  rating: 5,
                },
              ],
            ]),
            sec(
              "comparison",
              "why-us",
              {
                heading: "Why choose us",
                subheading: "What sets our abayas apart",
                us_label: "Us",
                them_label: "Others",
              },
              [
                [
                  "row",
                  {
                    us: "Made to your measurements, at no extra cost",
                    them: "Customisation charged as an extra",
                  },
                ],
                [
                  "row",
                  { us: "Fine fabrics, chosen piece by piece", them: "Mass-produced fabrics" },
                ],
                [
                  "row",
                  { us: "Personal help from our stylists", them: "Little help once you've paid" },
                ],
                [
                  "row",
                  { us: "New designs every week", them: "The same designs season after season" },
                ],
                [
                  "row",
                  {
                    us: "Made to order, so nothing goes to waste",
                    them: "Fast fashion and overstock",
                  },
                ],
                [
                  "row",
                  { us: "Pay by card, wallet or cash on delivery", them: "Card payment only" },
                ],
              ],
            ),
            sec("product_recommendations", "related", { show_recently_viewed: true, columns: 4 }),
            sec("faq", "faq", { heading: "Questions, answered" }, [
              [
                "row",
                {
                  question: "Does every abaya come with a sheila?",
                  answer:
                    "<p>Yes. Each abaya comes with a matching sheila in the same or a coordinating fabric.</p>",
                },
              ],
              [
                "row",
                {
                  question: "How do I choose my size?",
                  answer:
                    "<p>Our sizes are in inches: measure from the top of your shoulder to the floor, without shoes, and choose the closest size. Most customers choose between 54 and 58 inches. The size guide on every product has the full chart.</p>",
                },
              ],
              [
                "row",
                {
                  question: "How long do made-to-measure orders take?",
                  answer: "<p>Made-to-measure abayas are ready in 10–12 working days.</p>",
                },
              ],
              [
                "row",
                {
                  question: "Can I exchange my order?",
                  answer:
                    "<p>Ready-to-wear pieces can be exchanged within 7 days if unworn and with tags. Made-to-measure pieces can't be exchanged.</p>",
                },
              ],
            ]),
            sec("trust_badges", "promises", { color_scheme: "scheme-2" }, [
              [
                "item",
                { icon: "truck", title: "Free shipping", text: "On orders over a set amount" },
              ],
              [
                "item",
                {
                  icon: "shield",
                  title: "Quality guarantee",
                  text: "Premium fabrics, checked by hand",
                },
              ],
              [
                "item",
                {
                  icon: "sparkle",
                  title: "Hand-finished",
                  text: "Every piece pressed and finished in the studio",
                },
              ],
            ]),
          ],
        },
      ),
  },
  {
    key: "bazaar",
    name: "Bazaar",
    description: "Bold fashion look: big slideshow, uppercase headings, blush and gold.",
    build: () =>
      theme(
        {
          primary_color: "#8a1c3b",
          heading_font: "montserrat",
          body_font: "jost",
          heading_weight: "700",
          heading_case: "uppercase",
          button_radius: 0,
          card_image_ratio: "portrait",
          sale_color: "#b3123e",
        },
        [
          {
            id: "scheme-1",
            name: "White",
            background: "#ffffff",
            surface: "#f7f2ef",
            text: "#141414",
            muted: "#595959",
            accent: "#141414",
            accent_text: "#ffffff",
            border: "#e6e0dc",
          },
          {
            id: "scheme-2",
            name: "Blush",
            background: "#f8ece8",
            surface: "#ffffff",
            text: "#2a1418",
            muted: "#6b4d52",
            accent: "#8a1c3b",
            accent_text: "#ffffff",
            border: "#ecd6cf",
          },
          {
            id: "scheme-3",
            name: "Night and gold",
            background: "#141414",
            surface: "#222222",
            text: "#ffffff",
            muted: "#c9c9c9",
            accent: "#d4af37",
            accent_text: "#141414",
            border: "#333333",
          },
        ],
        [
          sec("announcement_bar", "announcement", { color_scheme: "scheme-3" }, [
            ["announcement", { text: "Cash on delivery all over Pakistan" }],
            ["announcement", { text: "New arrivals every Friday", link: "/products?sort=newest" }],
          ]),
          sec("header", "header", { layout: "center" }),
        ],
        [sec("footer", "footer", { color_scheme: "scheme-3" })],
        {
          home: [
            sec("slideshow", "slideshow", { height: "large", color_scheme: "scheme-3" }, [
              [
                "slide",
                {
                  heading: "The festive edit",
                  subheading: "Embroidered lawn, chiffon and silk",
                  button_label: "Shop the edit",
                },
              ],
              [
                "slide",
                {
                  heading: "Ready to wear",
                  subheading: "Stitched and delivered in 3 days",
                  button_label: "Shop now",
                },
              ],
            ]),
            sec("trust_badges", "badges"),
            sec("featured_collection", "featured", { limit: 8, color_scheme: "scheme-1" }),
            sec("collection_list", "collections", {
              image_ratio: "portrait",
              color_scheme: "scheme-2",
            }),
            sec("image_with_text", "story", {}),
            sec("new_arrivals", "new", { limit: 8 }),
            sec("testimonials", "reviews"),
            sec("faq", "faq"),
          ],
          ...standardPages(),
        },
      ),
  },
  {
    key: "minimal",
    name: "Minimal",
    description: "Clean and quiet: one typeface, lots of white space, pill buttons.",
    build: () =>
      theme(
        {
          primary_color: "#111111",
          heading_font: "inter",
          body_font: "inter",
          heading_weight: "500",
          button_radius: 40,
          card_image_ratio: "square",
          card_image_fit: "contain",
          section_spacing: "spacious",
          max_width: 1200,
        },
        [
          {
            id: "scheme-1",
            name: "White",
            background: "#ffffff",
            surface: "#f4f4f4",
            text: "#111111",
            muted: "#5c5c5c",
            accent: "#111111",
            accent_text: "#ffffff",
            border: "#e5e5e5",
          },
          {
            id: "scheme-2",
            name: "Light gray",
            background: "#f4f4f4",
            surface: "#ffffff",
            text: "#111111",
            muted: "#575757",
            accent: "#111111",
            accent_text: "#ffffff",
            border: "#e0e0e0",
          },
          {
            id: "scheme-3",
            name: "Black",
            background: "#111111",
            surface: "#1d1d1d",
            text: "#ffffff",
            muted: "#bdbdbd",
            accent: "#ffffff",
            accent_text: "#111111",
            border: "#2b2b2b",
          },
        ],
        [
          sec("announcement_bar", "announcement", {}, []),
          sec("header", "header", { show_search: true }),
        ],
        [sec("footer", "footer", { color_scheme: "scheme-1" })],
        {
          home: [
            sec("rich_text", "intro", { width: "wide" }, [
              ["heading", { heading: "Less, but better.", size: "large" }],
              ["text", { text: "<p>Everyday essentials, designed to last.</p>" }],
              ["buttons", { label: "Shop all", link: "/products" }],
            ]),
            sec("new_arrivals", "new", { limit: 8 }),
            sec("multicolumn", "values", { color_scheme: "scheme-2", image_ratio: "square" }, [
              [
                "column",
                { title: "Considered materials", text: "<p>Chosen to look good for years.</p>" },
              ],
              [
                "column",
                { title: "Delivered to your door", text: "<p>Nationwide in 3–5 days.</p>" },
              ],
              [
                "column",
                { title: "Easy exchanges", text: "<p>Within 7 days, no questions asked.</p>" },
              ],
            ]),
            sec("featured_collection", "featured", { limit: 4 }),
          ],
          ...standardPages(),
        },
      ),
  },
];

// Every preset has the Reviews app's pieces (shown only while the app is installed).
for (const p of PRESETS) {
  const build = p.build;
  p.build = () => {
    const t = build();
    return addReviewsToTheme(t, true) ?? t;
  };
}

export const presetByKey = (key: string) => PRESETS.find((p) => p.key === key);

/** The theme a store without one renders. */
export const defaultTheme = () => PRESETS[0]!.build();
