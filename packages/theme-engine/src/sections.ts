import type { Field, Option } from "./fields";

/**
 * Registered sections (PRD §11.2): a theme can only contain these. Each lists
 * its settings and the blocks it can hold; the editor builds its forms from
 * this, the API validates against it and the storefront maps each type to a
 * component.
 */

export const TEMPLATE_KEYS = [
  "home",
  "product",
  "collection",
  "list_collections",
  "cart",
  "search",
  "page",
  "blog",
  "article",
  "not_found",
] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export const TEMPLATE_LABELS: Record<TemplateKey, string> = {
  home: "Home page",
  product: "Products",
  collection: "Collections and categories",
  list_collections: "Collections list",
  cart: "Cart",
  search: "Search",
  page: "Pages",
  blog: "Blogs",
  article: "Blog posts",
  not_found: "404 page",
};

/** Where the editor's preview goes for each template (product and page: the editor picks one). */
export const TEMPLATE_PREVIEW_PATHS: Record<TemplateKey, string> = {
  home: "/",
  product: "/products",
  collection: "/products",
  list_collections: "/collections",
  cart: "/cart",
  search: "/search?q=a",
  page: "/",
  blog: "/blogs/news",
  article: "/blogs/news",
  not_found: "/this-page-does-not-exist",
};

export type GroupKey = "header" | "footer";

export interface BlockDef {
  type: string;
  name: string;
  settings: Field[];
  /** At most this many of this block in one section. */
  limit?: number;
  /** Offered and shown only while this app is installed (e.g. "reviews"). */
  requires_app?: string;
}

export interface SectionDef {
  type: string;
  name: string;
  /** Editor grouping in "Add section". */
  category:
    | "banner"
    | "products"
    | "text"
    | "media"
    | "layout"
    | "custom"
    | "main"
    | "header"
    | "footer"
    | "apps";
  settings: Field[];
  blocks?: BlockDef[];
  max_blocks?: number;
  /** Where it can be added: a section group, or templates ("*" = every template). */
  enabled_on: { group: GroupKey } | { templates: TemplateKey[] | "*" };
  /** The page's own content: one per template, can't be removed or duplicated. */
  main?: TemplateKey;
  /** At most this many per list (header: 1). */
  limit?: number;
  /** Offered and shown only while this app is installed (e.g. "reviews"). */
  requires_app?: string;
  /** What a newly added section starts with. */
  preset?: {
    settings?: Record<string, unknown>;
    blocks?: { type: string; settings?: Record<string, unknown> }[];
  };
}

const o = (...pairs: [string, string][]): Option[] =>
  pairs.map(([value, label]) => ({ value, label }));

const scheme = (d = "scheme-1"): Field => ({
  id: "color_scheme",
  type: "color_scheme",
  label: "Color scheme",
  default: d,
});
const heading = (d = "", label = "Heading"): Field => ({
  id: "heading",
  type: "text",
  label,
  default: d,
  max: 120,
});
const columns = (d: number, min = 2, max = 5): Field => ({
  id: "columns",
  type: "range",
  label: "Columns on desktop",
  min,
  max,
  default: d,
});
const align: Field = {
  id: "alignment",
  type: "select",
  label: "Text alignment",
  options: o(["left", "Left"], ["center", "Center"], ["right", "Right"]),
  default: "center",
};
const headingSize: Field = {
  id: "size",
  type: "select",
  label: "Size",
  options: o(["small", "Small"], ["medium", "Medium"], ["large", "Large"]),
  default: "medium",
};

const HEADING_BLOCK: BlockDef = {
  type: "heading",
  name: "Heading",
  settings: [heading("Heading"), headingSize],
  limit: 2,
};
const TEXT_BLOCK: BlockDef = {
  type: "text",
  name: "Text",
  settings: [
    {
      id: "text",
      type: "richtext",
      label: "Text",
      default: "<p>Share something about your brand.</p>",
    },
  ],
};
const BUTTONS_BLOCK: BlockDef = {
  type: "buttons",
  name: "Buttons",
  limit: 1,
  settings: [
    { id: "label", type: "text", label: "First button label", default: "Shop now", max: 40 },
    { id: "link", type: "link", label: "First button link", default: "/products" },
    {
      id: "style",
      type: "select",
      label: "First button style",
      options: o(["solid", "Solid"], ["outline", "Outline"]),
      default: "solid",
    },
    { id: "label_2", type: "text", label: "Second button label", default: "", max: 40 },
    { id: "link_2", type: "link", label: "Second button link", default: "" },
  ],
};

/** A Custom section block: its own settings plus column, alignment and visibility. */
function cb(type: string, name: string, settings: Field[]): BlockDef {
  return {
    type,
    name,
    settings: [
      ...settings,
      { type: "header", label: "Layout" },
      {
        id: "column",
        type: "select",
        label: "Column",
        options: o(["1", "Column 1"], ["2", "Column 2"], ["3", "Column 3"], ["4", "Column 4"]),
        default: "1",
      },
      {
        id: "align",
        type: "select",
        label: "Alignment",
        options: o(["left", "Left"], ["center", "Center"], ["right", "Right"]),
        default: "left",
      },
      {
        id: "visibility",
        type: "select",
        label: "Show on",
        options: o(["all", "All screens"], ["desktop", "Desktop only"], ["mobile", "Phones only"]),
        default: "all",
      },
    ],
  };
}

export const ICONS = o(
  ["truck", "Delivery truck"],
  ["cash", "Cash"],
  ["card", "Card"],
  ["return", "Return"],
  ["shield", "Shield"],
  ["chat", "Chat"],
  ["phone", "Phone"],
  ["gift", "Gift"],
  ["star", "Star"],
  ["heart", "Heart"],
  ["leaf", "Leaf"],
  ["clock", "Clock"],
  ["check", "Check"],
  ["tag", "Tag"],
  ["sparkle", "Sparkle"],
  ["box", "Parcel"],
  ["lock", "Lock"],
  ["whatsapp", "WhatsApp"],
);

export const SECTION_DEFS: SectionDef[] = [
  // ───────────── Header group ─────────────
  {
    type: "announcement_bar",
    name: "Announcement bar",
    category: "header",
    enabled_on: { group: "header" },
    limit: 1,
    max_blocks: 5,
    settings: [
      scheme("scheme-3"),
      { id: "rotate", type: "checkbox", label: "Rotate announcements", default: true },
    ],
    blocks: [
      {
        type: "announcement",
        name: "Announcement",
        settings: [
          {
            id: "text",
            type: "text",
            label: "Text",
            default: "Free delivery on orders over Rs 3,000",
            max: 120,
          },
          { id: "link", type: "link", label: "Link" },
        ],
      },
    ],
    preset: { blocks: [{ type: "announcement" }] },
  },
  {
    type: "popup",
    name: "Popup",
    category: "header",
    enabled_on: { group: "header" },
    limit: 1,
    settings: [
      {
        id: "popup_type",
        type: "select",
        label: "Popup type",
        options: o(
          ["code", "Show a discount code"],
          ["signup", "Email signup"],
          ["signup_code", "Email signup, then show the code"],
        ),
        default: "code",
      },
      {
        id: "layout",
        type: "select",
        label: "Layout",
        options: o(
          ["image_left", "Image on the left"],
          ["image_right", "Image on the right"],
          ["center", "Centered, with an icon"],
        ),
        default: "image_left",
      },
      {
        id: "image",
        type: "image",
        label: "Image",
        info: "Hidden on phones to keep the popup small.",
        visible_if: [{ id: "layout", in: ["image_left", "image_right"] }],
      },
      {
        id: "icon",
        type: "select",
        label: "Icon",
        options: [{ value: "", label: "None" }, ...ICONS],
        default: "gift",
        visible_if: [{ id: "layout", in: ["center"] }],
      },
      { type: "header", label: "Text" },
      {
        id: "eyebrow",
        type: "text",
        label: "Small heading",
        default: "Limited time offer",
        max: 60,
      },
      heading("Get 15% off"),
      { ...headingSize, id: "heading_size", label: "Heading size", default: "large" },
      {
        id: "text",
        type: "textarea",
        label: "Text",
        default: "Use this code at checkout:",
        max: 300,
      },
      {
        id: "code",
        type: "text",
        label: "Discount code",
        default: "WELCOME15",
        max: 40,
        info: "Create the code under Discounts first. Shoppers can copy it with one tap.",
        visible_if: [{ id: "popup_type", in: ["code", "signup_code"] }],
      },
      {
        id: "button_label",
        type: "text",
        label: "Button label",
        default: "Shop now",
        max: 40,
        info: "Leave empty for no button.",
        visible_if: [{ id: "popup_type", in: ["code"] }],
      },
      {
        id: "button_link",
        type: "link",
        label: "Button link",
        default: "/products",
        visible_if: [{ id: "popup_type", in: ["code"] }],
      },
      {
        type: "header",
        label: "Email form",
        visible_if: [{ id: "popup_type", in: ["signup", "signup_code"] }],
      },
      {
        id: "email_placeholder",
        type: "text",
        label: "Email box text",
        default: "Type your email",
        max: 60,
        visible_if: [{ id: "popup_type", in: ["signup", "signup_code"] }],
      },
      {
        id: "submit_label",
        type: "text",
        label: "Form button label",
        default: "Join now",
        max: 40,
        visible_if: [{ id: "popup_type", in: ["signup", "signup_code"] }],
      },
      {
        id: "consent",
        type: "text",
        label: "Note under the form",
        default: "I agree to receive news and offers from {{ store.name }}.",
        max: 200,
        visible_if: [{ id: "popup_type", in: ["signup", "signup_code"] }],
      },
      {
        id: "privacy_link",
        type: "link",
        label: "Privacy policy link",
        info: "Leave empty to hide the link.",
        visible_if: [{ id: "popup_type", in: ["signup", "signup_code"] }],
      },
      {
        id: "success_heading",
        type: "text",
        label: "After signup: heading",
        default: "You're on the list",
        max: 80,
        visible_if: [{ id: "popup_type", in: ["signup", "signup_code"] }],
      },
      {
        id: "success_text",
        type: "textarea",
        label: "After signup: text",
        default: "Thanks for joining. Here is your code:",
        max: 300,
        visible_if: [{ id: "popup_type", in: ["signup", "signup_code"] }],
      },
      {
        type: "paragraph",
        label: "Signups are added to Customers with email marketing on and the tag “popup”.",
        visible_if: [{ id: "popup_type", in: ["signup", "signup_code"] }],
      },
      { type: "header", label: "When to show" },
      {
        id: "trigger",
        type: "select",
        label: "Open",
        options: o(
          ["delay", "After a few seconds"],
          ["scroll", "After scrolling half the page"],
          ["exit", "When the shopper is about to leave"],
        ),
        default: "delay",
        info: "“About to leave” works with a mouse; on phones the popup opens after the delay.",
      },
      {
        id: "delay",
        type: "range",
        label: "Delay",
        min: 0,
        max: 60,
        unit: "s",
        default: 5,
      },
      {
        id: "pages",
        type: "select",
        label: "Show on",
        options: o(["all", "Every page"], ["home", "Home page only"]),
        default: "all",
      },
      { id: "show_on_mobile", type: "checkbox", label: "Show on phones", default: true },
      {
        id: "frequency_days",
        type: "range",
        label: "After closing, show again after",
        min: 1,
        max: 30,
        unit: " days",
        default: 7,
        info: "Shoppers who signed up don't see it again.",
      },
      { type: "header", label: "Style" },
      scheme(),
      {
        id: "overlay",
        type: "range",
        label: "Darken the page behind",
        min: 0,
        max: 90,
        step: 10,
        unit: "%",
        default: 50,
      },
    ],
  },
  {
    type: "header",
    name: "Header",
    category: "header",
    enabled_on: { group: "header" },
    limit: 1,
    settings: [
      {
        id: "logo",
        type: "image",
        label: "Logo image",
        info: "Leave empty to show the store name.",
      },
      {
        id: "logo_width",
        type: "range",
        label: "Logo width",
        min: 60,
        max: 260,
        step: 10,
        unit: "px",
        default: 140,
      },
      { id: "menu", type: "menu", label: "Menu", default: "main-menu" },
      {
        id: "layout",
        type: "select",
        label: "Desktop layout",
        options: o(["left", "Logo left, menu next to it"], ["center", "Logo in the middle"]),
        default: "left",
      },
      { id: "sticky", type: "checkbox", label: "Stick to the top when scrolling", default: true },
      { id: "show_search", type: "checkbox", label: "Show search", default: true },
      {
        id: "live_search",
        type: "checkbox",
        label: "Suggest products while typing",
        default: true,
        info: "Shows matching products with photo and price as shoppers type.",
      },
      {
        id: "search_popular_heading",
        type: "text",
        label: "Search panel: popular heading",
        default: "Popular searches",
        max: 40,
        info: "Shown when the search box opens, before anything is typed.",
        visible_if: [{ id: "live_search", in: [true] }],
      },
      {
        id: "search_popular",
        type: "collections",
        max: 8,
        label: "Search panel: popular collections",
        info: "Leave empty to show your biggest collections.",
        visible_if: [{ id: "live_search", in: [true] }],
      },
      {
        id: "search_new_heading",
        type: "text",
        label: "Search panel: products heading",
        default: "New in",
        max: 40,
        visible_if: [{ id: "live_search", in: [true] }],
      },
      {
        id: "search_new_collection",
        type: "collection",
        label: "Search panel: products from",
        info: "Leave empty for your newest products.",
        visible_if: [{ id: "live_search", in: [true] }],
      },
      {
        id: "mobile_layout",
        type: "select",
        label: "Phone layout",
        options: o(
          ["center", "Menu, logo in the middle, search and bag"],
          ["left", "Menu, logo, account and bag"],
        ),
        default: "center",
      },
      scheme(),
    ],
  },
  // ───────────── Footer group ─────────────
  {
    type: "footer",
    name: "Footer",
    category: "footer",
    enabled_on: { group: "footer" },
    limit: 1,
    max_blocks: 6,
    settings: [
      scheme("scheme-2"),
      { id: "show_social", type: "checkbox", label: "Show social media icons", default: true },
      {
        id: "show_market_selector",
        type: "checkbox",
        label: "Show country / currency selector",
        default: true,
      },
      {
        id: "copyright",
        type: "text",
        label: "Copyright text",
        default: "",
        max: 200,
        info: "Empty: © year and store name.",
      },
      {
        id: "show_powered_by",
        type: "checkbox",
        label: "Show “Powered by ShopsYard”",
        default: true,
      },
    ],
    blocks: [
      {
        type: "brand",
        name: "Store information",
        limit: 1,
        settings: [
          { id: "text", type: "richtext", label: "Text", default: "" },
          { id: "show_email", type: "checkbox", label: "Show contact email", default: true },
        ],
      },
      {
        type: "menu",
        name: "Menu",
        settings: [
          heading("Quick links"),
          { id: "menu", type: "menu", label: "Menu", default: "footer" },
        ],
      },
      {
        type: "text",
        name: "Text",
        settings: [
          heading("About us"),
          { id: "text", type: "richtext", label: "Text", default: "" },
        ],
      },
    ],
    preset: {
      blocks: [
        { type: "brand" },
        { type: "menu", settings: { heading: "Shop", menu: "main-menu" } },
        { type: "menu", settings: { heading: "Help", menu: "footer" } },
      ],
    },
  },

  // ───────────── Banners ─────────────
  {
    type: "image_banner",
    name: "Image banner",
    category: "banner",
    enabled_on: { templates: "*" },
    max_blocks: 3,
    settings: [
      { id: "image", type: "image", label: "Image" },
      { id: "mobile_image", type: "image", label: "Mobile image", info: "Optional, for phones." },
      {
        id: "height",
        type: "select",
        label: "Height",
        options: o(
          ["small", "Small"],
          ["medium", "Medium"],
          ["large", "Large"],
          ["adapt", "Fit the image"],
        ),
        default: "medium",
      },
      {
        id: "overlay",
        type: "range",
        label: "Image overlay",
        min: 0,
        max: 90,
        step: 10,
        unit: "%",
        default: 30,
      },
      {
        id: "position",
        type: "select",
        label: "Content position",
        options: o(
          ["top-left", "Top left"],
          ["center-left", "Middle left"],
          ["bottom-left", "Bottom left"],
          ["center", "Middle"],
          ["bottom-center", "Bottom middle"],
          ["center-right", "Middle right"],
        ),
        default: "center",
      },
      align,
      { id: "text_light", type: "checkbox", label: "White text on the image", default: true },
      scheme(),
    ],
    blocks: [HEADING_BLOCK, TEXT_BLOCK, BUTTONS_BLOCK],
    preset: {
      blocks: [
        { type: "heading", settings: { heading: "Image banner", size: "large" } },
        { type: "text", settings: { text: "<p>Tell customers about your new collection.</p>" } },
        { type: "buttons" },
      ],
    },
  },
  {
    type: "image_only_banner",
    name: "Image banner (image only)",
    category: "banner",
    enabled_on: { templates: "*" },
    settings: [
      {
        type: "paragraph",
        label:
          "For ready-made banner pictures with the text already in them. Shown whole, never cropped.",
      },
      {
        id: "image",
        type: "image",
        label: "Image",
        info: "Wide images work best, e.g. 1920 × 700 px.",
      },
      {
        id: "mobile_image",
        type: "image",
        label: "Mobile image",
        info: "Optional. A taller picture for phones, e.g. 1080 × 1350 px.",
      },
      {
        id: "link",
        type: "link",
        label: "Link",
        info: "Optional. Where a tap on the banner goes.",
      },
      { id: "alt", type: "text", label: "Description for screen readers", default: "", max: 200 },
      {
        id: "width",
        type: "select",
        label: "Width",
        options: o(["full", "Full page width"], ["contained", "Page width"]),
        default: "full",
      },
      { id: "rounded", type: "checkbox", label: "Rounded corners", default: false },
      { id: "spacing", type: "checkbox", label: "Space above and below", default: false },
      scheme(),
    ],
  },
  {
    type: "banner_slider",
    name: "Banner slider (images only)",
    category: "banner",
    enabled_on: { templates: "*" },
    max_blocks: 8,
    settings: [
      {
        type: "paragraph",
        label: "Ready-made banner pictures that slide. Use the same size for every banner.",
      },
      { id: "autoplay", type: "checkbox", label: "Change banners automatically", default: true },
      { id: "speed", type: "range", label: "Change every", min: 3, max: 10, unit: "s", default: 5 },
      {
        id: "width",
        type: "select",
        label: "Width",
        options: o(["full", "Full page width"], ["contained", "Page width"]),
        default: "full",
      },
      { id: "rounded", type: "checkbox", label: "Rounded corners", default: false },
      scheme(),
    ],
    blocks: [
      {
        type: "banner",
        name: "Banner",
        settings: [
          { id: "image", type: "image", label: "Image" },
          {
            id: "mobile_image",
            type: "image",
            label: "Mobile image",
            info: "Optional, for phones.",
          },
          { id: "link", type: "link", label: "Link" },
          {
            id: "alt",
            type: "text",
            label: "Description for screen readers",
            default: "",
            max: 200,
          },
        ],
      },
    ],
    preset: { blocks: [{ type: "banner" }, { type: "banner" }] },
  },
  {
    type: "image_grid",
    name: "Image grid",
    category: "banner",
    enabled_on: { templates: "*" },
    max_blocks: 8,
    settings: [
      heading(""),
      {
        id: "columns",
        type: "range",
        label: "Images per row on desktop",
        min: 1,
        max: 4,
        default: 3,
      },
      {
        id: "columns_mobile",
        type: "select",
        label: "Images per row on phones",
        options: o(["1", "1"], ["2", "2"]),
        default: "1",
      },
      {
        id: "gap",
        type: "select",
        label: "Space between images",
        options: o(["none", "None"], ["small", "Small"], ["large", "Large"]),
        default: "small",
      },
      { id: "rounded", type: "checkbox", label: "Rounded corners", default: true },
      { id: "full_width", type: "checkbox", label: "Full page width", default: false },
      scheme(),
    ],
    blocks: [
      {
        type: "image",
        name: "Image",
        settings: [
          { id: "image", type: "image", label: "Image" },
          { id: "link", type: "link", label: "Link" },
          {
            id: "caption",
            type: "text",
            label: "Caption",
            default: "",
            max: 80,
            info: "Optional, shown under the image.",
          },
          {
            id: "alt",
            type: "text",
            label: "Description for screen readers",
            default: "",
            max: 200,
          },
        ],
      },
    ],
    preset: { blocks: [{ type: "image" }, { type: "image" }, { type: "image" }] },
  },
  {
    type: "slideshow",
    name: "Slideshow",
    category: "banner",
    enabled_on: { templates: "*" },
    max_blocks: 6,
    settings: [
      {
        id: "height",
        type: "select",
        label: "Height",
        options: o(["small", "Small"], ["medium", "Medium"], ["large", "Large"]),
        default: "medium",
      },
      { id: "autoplay", type: "checkbox", label: "Change slides automatically", default: true },
      { id: "speed", type: "range", label: "Change every", min: 3, max: 10, unit: "s", default: 5 },
      {
        id: "overlay",
        type: "range",
        label: "Image overlay",
        min: 0,
        max: 90,
        step: 10,
        unit: "%",
        default: 30,
      },
      scheme(),
    ],
    blocks: [
      {
        type: "slide",
        name: "Slide",
        settings: [
          { id: "image", type: "image", label: "Image" },
          heading("Slide heading"),
          { id: "subheading", type: "textarea", label: "Subheading", default: "", max: 240 },
          { id: "button_label", type: "text", label: "Button label", default: "Shop now", max: 40 },
          { id: "button_link", type: "link", label: "Button link", default: "/products" },
          align,
        ],
      },
    ],
    preset: {
      blocks: [
        { type: "slide", settings: { heading: "New season" } },
        { type: "slide", settings: { heading: "Best sellers" } },
      ],
    },
  },
  {
    type: "hero",
    name: "Text banner",
    category: "banner",
    enabled_on: { templates: "*" },
    settings: [
      heading("", "Heading (empty: store name)"),
      { id: "subheading", type: "textarea", label: "Subheading", default: "", max: 240 },
      { id: "button_label", type: "text", label: "Button label", default: "Shop all", max: 40 },
      { id: "button_link", type: "link", label: "Button link", default: "/products" },
      {
        id: "alignment",
        type: "select",
        label: "Text alignment",
        options: o(["left", "Left"], ["center", "Center"]),
        default: "left",
      },
      scheme("scheme-2"),
    ],
  },

  {
    type: "hero_products",
    name: "Banner with product list",
    category: "banner",
    enabled_on: { templates: "*" },
    settings: [
      { id: "image", type: "image", label: "Image" },
      { id: "mobile_image", type: "image", label: "Mobile image", info: "Optional, for phones." },
      heading(""),
      { id: "subheading", type: "textarea", label: "Subheading", default: "", max: 240 },
      { id: "button_label", type: "text", label: "Button label", default: "", max: 40 },
      { id: "button_link", type: "link", label: "Button link", default: "/products" },
      {
        id: "height",
        type: "select",
        label: "Height",
        options: o(["medium", "Medium"], ["large", "Large"], ["full", "Full screen"]),
        default: "large",
      },
      {
        id: "overlay",
        type: "range",
        label: "Image overlay",
        min: 0,
        max: 90,
        step: 10,
        unit: "%",
        default: 10,
      },
      { type: "header", label: "Product list" },
      { id: "list_heading", type: "text", label: "List heading", default: "Best sellers", max: 60 },
      {
        id: "collection",
        type: "collection",
        label: "Collection",
        info: "Empty: your first collection with products.",
      },
      { id: "limit", type: "range", label: "Products to show", min: 3, max: 12, default: 8 },
      { id: "view_all_label", type: "text", label: "Link label", default: "View all", max: 40 },
      scheme("scheme-3"),
    ],
  },

  // ───────────── Products and collections ─────────────
  {
    type: "featured_collection",
    name: "Featured collection",
    category: "products",
    enabled_on: { templates: "*" },
    settings: [
      heading("", "Heading (empty: collection title)"),
      {
        id: "collection",
        type: "collection",
        label: "Collection",
        info: "Empty: your first collection with products.",
      },
      { id: "limit", type: "range", label: "Products to show", min: 2, max: 12, default: 4 },
      columns(4),
      { id: "show_view_all", type: "checkbox", label: "Show “View all”", default: true },
      {
        id: "view_all_label",
        type: "text",
        label: "“View all” label",
        default: "View all",
        max: 40,
      },
      scheme(),
    ],
  },
  {
    type: "featured_products",
    name: "Featured products",
    category: "products",
    enabled_on: { templates: "*" },
    settings: [
      heading("Featured products"),
      { id: "products", type: "products", label: "Products", max: 12 },
      columns(4),
      scheme(),
    ],
  },
  {
    type: "new_arrivals",
    name: "New arrivals",
    category: "products",
    enabled_on: { templates: "*" },
    settings: [
      heading("New arrivals"),
      { id: "limit", type: "range", label: "Products to show", min: 2, max: 12, default: 8 },
      columns(4),
      {
        id: "load_on_scroll",
        type: "checkbox",
        label: "Load more products as shoppers scroll",
        default: false,
        info: "Shows the products above first, then adds the next ones when shoppers reach the end of the grid.",
      },
      {
        id: "scroll_max",
        type: "range",
        label: "Stop after this many products",
        min: 12,
        max: 96,
        step: 12,
        default: 48,
        info: "So shoppers can still reach the footer. “View all” links to every new product.",
        visible_if: [{ id: "load_on_scroll", in: [true] }],
      },
      scheme(),
    ],
  },
  {
    type: "collection_list",
    name: "Collection list",
    category: "products",
    enabled_on: { templates: "*" },
    settings: [
      heading("Shop by collection"),
      {
        id: "collections",
        type: "collections",
        label: "Collections",
        max: 12,
        info: "Empty: collections with products.",
      },
      columns(3, 2, 6),
      {
        id: "image_ratio",
        type: "select",
        label: "Image shape",
        options: o(
          ["square", "Square"],
          ["portrait", "Portrait"],
          ["landscape", "Landscape"],
          ["circle", "Circle"],
        ),
        default: "landscape",
        info: "Circle: the name sits on the picture, without a product count.",
      },
      scheme(),
    ],
  },
  {
    type: "category_list",
    name: "Category list",
    category: "products",
    enabled_on: { templates: "*" },
    settings: [
      heading("Shop by category"),
      {
        id: "heading_size",
        type: "radio",
        label: "Heading size",
        options: o(["small", "Small"], ["medium", "Medium"], ["large", "Large"]),
        default: "medium",
      },
      {
        id: "source",
        type: "radio",
        label: "Categories",
        options: o(["all", "All categories"], ["chosen", "Choose categories"]),
        default: "all",
      },
      {
        id: "categories",
        type: "categories",
        label: "Chosen categories",
        max: 24,
        info: "Shown in this order.",
        visible_if: [{ id: "source", in: ["chosen"] }],
      },
      {
        id: "limit",
        type: "range",
        label: "Categories to show",
        min: 2,
        max: 24,
        default: 6,
        info: "Top-level categories that have products.",
        visible_if: [{ id: "source", in: ["all"] }],
      },
      {
        id: "show_view_all",
        type: "checkbox",
        label: "Show “View all” when there are more categories than shown",
        default: false,
        visible_if: [{ id: "source", in: ["all"] }],
      },
      {
        id: "view_all_label",
        type: "text",
        label: "“View all” label",
        default: "View all",
        max: 40,
        visible_if: [
          { id: "source", in: ["all"] },
          { id: "show_view_all", in: [true] },
        ],
      },
      {
        id: "view_all_link",
        type: "link",
        label: "“View all” link",
        default: "/products",
        visible_if: [
          { id: "source", in: ["all"] },
          { id: "show_view_all", in: [true] },
        ],
      },

      { type: "header", label: "Style" },
      {
        id: "style",
        type: "select",
        label: "Style",
        options: o(
          ["card", "Card (name on the picture)"],
          ["circle", "Circle (name under the picture)"],
        ),
        default: "card",
      },
      {
        id: "image_ratio",
        type: "select",
        label: "Image ratio",
        options: o(["square", "Square"], ["portrait", "Portrait"], ["landscape", "Landscape"]),
        default: "landscape",
        info: "Add images by editing your categories.",
        visible_if: [{ id: "style", in: ["card"] }],
      },
      {
        id: "show_count",
        type: "checkbox",
        label: "Show product count",
        default: true,
        visible_if: [{ id: "style", in: ["card"] }],
      },
      {
        id: "circle_border",
        type: "checkbox",
        label: "Outline the circles",
        default: true,
        visible_if: [{ id: "style", in: ["circle"] }],
      },
      columns(3, 2, 8),
      scheme(),

      { type: "header", label: "Layout" },
      {
        id: "layout",
        type: "select",
        label: "Layout",
        options: o(
          ["slider", "Sliding row on desktop and mobile"],
          ["mobile_slider", "Grid on desktop, sliding row on mobile"],
          ["grid", "Grid everywhere"],
        ),
        default: "slider",
        info: "A sliding row scrolls sideways when the categories don't all fit.",
      },
      {
        id: "mobile_columns",
        type: "radio",
        label: "Per row on mobile",
        options: o(["auto", "Auto"], ["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"]),
        default: "auto",
        info: "Auto: 2 cards or 3 circles, with part of the next one showing in a sliding row.",
      },
      {
        id: "autoplay",
        type: "checkbox",
        label: "Auto-scroll the sliding row",
        default: true,
        info: "Pauses while a shopper touches, hovers or focuses it.",
        visible_if: [{ id: "layout", in: ["slider", "mobile_slider"] }],
      },
      {
        id: "autoplay_seconds",
        type: "range",
        label: "Seconds between moves",
        min: 2,
        max: 10,
        default: 3,
        unit: "s",
        visible_if: [
          { id: "layout", in: ["slider", "mobile_slider"] },
          { id: "autoplay", in: [true] },
        ],
      },
      {
        id: "show_arrows",
        type: "checkbox",
        label: "Show arrows on desktop",
        default: true,
        visible_if: [{ id: "layout", in: ["slider", "mobile_slider"] }],
      },
    ],
  },
  {
    type: "product_recommendations",
    name: "Related products",
    category: "products",
    enabled_on: { templates: ["product"] },
    settings: [
      heading("You may also like"),
      { id: "limit", type: "range", label: "Products to show", min: 2, max: 8, default: 4 },
      columns(4),
      {
        id: "show_recently_viewed",
        type: "checkbox",
        label: "Add a “Recently viewed” tab",
        default: false,
        info: "Products this shopper looked at, remembered on their device.",
      },
      scheme(),
    ],
  },

  // ───────────── Text ─────────────
  {
    type: "rich_text",
    name: "Rich text",
    category: "text",
    enabled_on: { templates: "*" },
    max_blocks: 6,
    settings: [
      align,
      {
        id: "width",
        type: "select",
        label: "Width",
        options: o(["narrow", "Narrow"], ["wide", "Wide"]),
        default: "narrow",
      },
      scheme(),
    ],
    blocks: [HEADING_BLOCK, TEXT_BLOCK, BUTTONS_BLOCK],
    preset: {
      blocks: [
        { type: "heading", settings: { heading: "Talk about your brand" } },
        { type: "text" },
      ],
    },
  },
  {
    type: "image_with_text",
    name: "Image with text",
    category: "text",
    enabled_on: { templates: "*" },
    max_blocks: 4,
    settings: [
      { id: "image", type: "image", label: "Image" },
      {
        id: "image_position",
        type: "select",
        label: "Image position on desktop",
        options: o(["left", "Image first"], ["right", "Image second"]),
        default: "left",
      },
      {
        id: "alignment",
        type: "select",
        label: "Text alignment",
        options: o(["left", "Left"], ["center", "Center"]),
        default: "left",
      },
      scheme(),
    ],
    blocks: [HEADING_BLOCK, TEXT_BLOCK, BUTTONS_BLOCK],
    preset: {
      blocks: [
        { type: "heading", settings: { heading: "Image with text" } },
        { type: "text", settings: { text: "<p>Pair text with an image to tell your story.</p>" } },
        { type: "buttons", settings: { label: "Learn more", link: "/pages/about" } },
      ],
    },
  },
  {
    type: "multicolumn",
    name: "Multicolumn",
    category: "text",
    enabled_on: { templates: "*" },
    max_blocks: 8,
    settings: [
      heading(""),
      columns(3, 1, 4),
      {
        id: "image_ratio",
        type: "select",
        label: "Image shape",
        options: o(
          ["square", "Square"],
          ["portrait", "Portrait"],
          ["landscape", "Landscape"],
          ["circle", "Circle"],
        ),
        default: "landscape",
      },
      align,
      scheme(),
    ],
    blocks: [
      {
        type: "column",
        name: "Column",
        settings: [
          { id: "image", type: "image", label: "Image" },
          { id: "title", type: "text", label: "Title", default: "Column", max: 80 },
          {
            id: "text",
            type: "richtext",
            label: "Text",
            default: "<p>Pair text with an image.</p>",
          },
          { id: "link_label", type: "text", label: "Link label", default: "", max: 40 },
          { id: "link", type: "link", label: "Link" },
        ],
      },
    ],
    preset: { blocks: [{ type: "column" }, { type: "column" }, { type: "column" }] },
  },
  {
    type: "trust_badges",
    name: "Icons with text",
    category: "text",
    enabled_on: { templates: "*" },
    max_blocks: 12,
    settings: [
      heading(""),
      {
        id: "layout",
        type: "select",
        label: "Layout",
        options: o(["row", "In a row"], ["grid", "Grid"]),
        default: "row",
      },
      scheme("scheme-2"),
    ],
    blocks: [
      {
        type: "item",
        name: "Item",
        settings: [
          { id: "icon", type: "select", label: "Icon", options: ICONS, default: "truck" },
          { id: "title", type: "text", label: "Title", default: "Fast delivery", max: 60 },
          { id: "text", type: "text", label: "Text", default: "", max: 160 },
        ],
      },
    ],
    preset: {
      blocks: [
        {
          type: "item",
          settings: {
            icon: "cash",
            title: "Cash on delivery",
            text: "Pay when your order arrives",
          },
        },
        {
          type: "item",
          settings: { icon: "truck", title: "Nationwide delivery", text: "Delivered in 3–5 days" },
        },
        {
          type: "item",
          settings: { icon: "return", title: "Easy returns", text: "7-day exchange" },
        },
      ],
    },
  },
  {
    type: "testimonials",
    name: "Testimonials",
    category: "text",
    enabled_on: { templates: "*" },
    max_blocks: 9,
    settings: [heading("What our customers say"), columns(3, 1, 3), scheme("scheme-2")],
    blocks: [
      {
        type: "quote",
        name: "Testimonial",
        settings: [
          {
            id: "quote",
            type: "textarea",
            label: "Quote",
            default: "Beautiful quality and quick delivery.",
            max: 500,
          },
          { id: "author", type: "text", label: "Name", default: "Ayesha K.", max: 80 },
          { id: "detail", type: "text", label: "Detail", default: "Lahore", max: 80 },
          { id: "rating", type: "range", label: "Stars (0 = none)", min: 0, max: 5, default: 5 },
        ],
      },
    ],
    preset: {
      blocks: [
        { type: "quote" },
        { type: "quote", settings: { author: "Sana R.", detail: "Karachi" } },
        { type: "quote", settings: { author: "Hira M.", detail: "Islamabad" } },
      ],
    },
  },
  {
    type: "comparison",
    name: "Comparison table",
    category: "text",
    enabled_on: { templates: "*" },
    max_blocks: 12,
    settings: [
      heading("Why choose us"),
      { id: "subheading", type: "text", label: "Subheading", default: "", max: 160 },
      { id: "us_label", type: "text", label: "Your column", default: "Us", max: 40 },
      { id: "them_label", type: "text", label: "Other column", default: "Others", max: 40 },
      scheme(),
    ],
    blocks: [
      {
        type: "row",
        name: "Row",
        settings: [
          { id: "us", type: "text", label: "You", default: "Made to your measurements", max: 160 },
          { id: "them", type: "text", label: "Others", default: "Standard sizes only", max: 160 },
        ],
      },
    ],
    preset: { blocks: [{ type: "row" }, { type: "row" }, { type: "row" }] },
  },
  {
    type: "faq",
    name: "Collapsible content",
    category: "text",
    enabled_on: { templates: "*" },
    max_blocks: 20,
    settings: [
      heading("Frequently asked questions"),
      { id: "open_first", type: "checkbox", label: "Open the first row", default: false },
      {
        id: "columns",
        type: "select",
        label: "Columns on desktop",
        options: o(["1", "One"], ["2", "Two"]),
        default: "1",
      },
      scheme(),
    ],
    blocks: [
      {
        type: "row",
        name: "Row",
        settings: [
          { id: "question", type: "text", label: "Heading", default: "Question", max: 200 },
          { id: "answer", type: "richtext", label: "Content", default: "<p>Answer.</p>" },
        ],
      },
    ],
    preset: {
      blocks: [
        {
          type: "row",
          settings: {
            question: "How long does delivery take?",
            answer: "<p>Orders arrive in 3–5 working days across Pakistan.</p>",
          },
        },
        {
          type: "row",
          settings: {
            question: "Can I pay cash on delivery?",
            answer: "<p>Yes, pay when your parcel arrives.</p>",
          },
        },
        {
          type: "row",
          settings: {
            question: "What is your exchange policy?",
            answer: "<p>Exchange unworn items within 7 days.</p>",
          },
        },
      ],
    },
  },

  // ───────────── Build your own ─────────────
  {
    type: "custom_section",
    name: "Custom section",
    category: "custom",
    enabled_on: { templates: "*" },
    max_blocks: 30,
    settings: [
      {
        type: "paragraph",
        label:
          "Build your own layout: choose columns, then add blocks and pick each block's column.",
      },
      { id: "columns", type: "range", label: "Columns", min: 1, max: 4, default: 2 },
      {
        id: "column_widths",
        type: "select",
        label: "Column widths (2 columns)",
        options: o(
          ["equal", "Equal"],
          ["wide-left", "Wider left (2:1)"],
          ["wide-right", "Wider right (1:2)"],
        ),
        default: "equal",
      },
      {
        id: "vertical_align",
        type: "select",
        label: "Line up columns",
        options: o(["top", "Top"], ["center", "Middle"], ["bottom", "Bottom"]),
        default: "center",
      },
      {
        id: "gap",
        type: "select",
        label: "Space between columns",
        options: o(["small", "Small"], ["medium", "Medium"], ["large", "Large"]),
        default: "medium",
      },
      {
        id: "width",
        type: "select",
        label: "Width",
        options: o(["narrow", "Narrow"], ["page", "Page width"], ["full", "Full page width"]),
        default: "page",
      },
      {
        id: "padding",
        type: "select",
        label: "Space above and below",
        options: o(["none", "None"], ["small", "Small"], ["medium", "Medium"], ["large", "Large"]),
        default: "medium",
      },
      {
        id: "mobile_reverse",
        type: "checkbox",
        label: "On phones, show the last column first",
        default: false,
      },
      { type: "header", label: "Background" },
      { id: "background_image", type: "image", label: "Background image" },
      {
        id: "overlay",
        type: "range",
        label: "Image overlay",
        min: 0,
        max: 90,
        step: 10,
        unit: "%",
        default: 40,
      },
      scheme(),
    ],
    blocks: [
      cb("heading", "Heading", [
        heading("Your heading"),
        {
          id: "size",
          type: "select",
          label: "Size",
          options: o(
            ["small", "Small"],
            ["medium", "Medium"],
            ["large", "Large"],
            ["xlarge", "Extra large"],
          ),
          default: "medium",
        },
      ]),
      cb("text", "Text", [
        {
          id: "text",
          type: "richtext",
          label: "Text",
          default: "<p>Share something about your brand.</p>",
        },
      ]),
      cb("image", "Image", [
        { id: "image", type: "image", label: "Image" },
        { id: "link", type: "link", label: "Link" },
        { id: "alt", type: "text", label: "Description for screen readers", default: "", max: 200 },
        { id: "rounded", type: "checkbox", label: "Rounded corners", default: true },
        {
          id: "max_width",
          type: "range",
          label: "Max width",
          min: 10,
          max: 100,
          step: 5,
          unit: "%",
          default: 100,
        },
      ]),
      cb("buttons", "Buttons", BUTTONS_BLOCK.settings),
      cb("video", "Video", [{ id: "video", type: "video", label: "YouTube or Vimeo link" }]),
      cb("icon", "Icon with text", [
        { id: "icon", type: "select", label: "Icon", options: ICONS, default: "truck" },
        { id: "title", type: "text", label: "Title", default: "Free delivery", max: 80 },
        { id: "text", type: "text", label: "Text", default: "", max: 200 },
      ]),
      cb("product", "Product card", [{ id: "product", type: "product", label: "Product" }]),
      cb("collection", "Collection card", [
        { id: "collection", type: "collection", label: "Collection" },
      ]),
      cb("countdown", "Countdown timer", [
        { id: "ends_at", type: "datetime", label: "Ends at" },
        { id: "title", type: "text", label: "Title", default: "Sale ends in", max: 80 },
        {
          id: "ended_text",
          type: "text",
          label: "Text when it has ended",
          default: "This offer has ended",
          max: 120,
        },
        {
          id: "hide_when_ended",
          type: "checkbox",
          label: "Hide when it has ended",
          default: false,
        },
      ]),
      cb("embed", "Embed", [
        {
          id: "url",
          type: "embed",
          label: "Link",
          info: "Google Maps, Instagram, TikTok, Facebook, Google Forms, Typeform, Spotify, SoundCloud, YouTube or Vimeo.",
        },
      ]),
      cb("divider", "Divider", []),
      cb("spacer", "Spacer", [
        {
          id: "height",
          type: "range",
          label: "Height",
          min: 8,
          max: 160,
          step: 8,
          unit: "px",
          default: 32,
        },
      ]),
    ],
    preset: {
      blocks: [
        { type: "image", settings: { column: "1" } },
        { type: "heading", settings: { column: "2", heading: "Your heading" } },
        { type: "text", settings: { column: "2" } },
        { type: "buttons", settings: { column: "2" } },
      ],
    },
  },
  {
    type: "embed",
    name: "Embed",
    category: "custom",
    enabled_on: { templates: "*" },
    settings: [
      heading(""),
      {
        id: "url",
        type: "embed",
        label: "Link",
        info: "Paste a link (not embed code) from Google Maps, Instagram, TikTok, Facebook, Google Forms, Typeform, Spotify, SoundCloud, YouTube or Vimeo.",
      },
      {
        id: "width",
        type: "select",
        label: "Width",
        options: o(["narrow", "Narrow"], ["page", "Page width"], ["full", "Full page width"]),
        default: "page",
      },
      {
        id: "height",
        type: "range",
        label: "Height (maps, forms and feeds)",
        min: 200,
        max: 1000,
        step: 50,
        unit: "px",
        default: 450,
      },
      scheme(),
    ],
  },

  {
    type: "custom_code",
    name: "Custom code",
    category: "custom",
    enabled_on: { templates: "*" },
    settings: [
      {
        id: "code",
        type: "code",
        label: "Code",
        default: '<div class="box">\n  <h2>Hello</h2>\n  <p>Write your own HTML here.</p>\n</div>',
        info: "HTML. Code with scripts runs in an isolated frame on the page.",
      },
      {
        id: "css",
        type: "code_css",
        label: "CSS",
        default: ".box {\n  padding: 48px 24px;\n  text-align: center;\n}",
        info: "Applies to this section only. Use :scope for the section itself.",
      },
    ],
  },

  // ───────────── Media and layout ─────────────
  {
    type: "video",
    name: "Video",
    category: "media",
    enabled_on: { templates: "*" },
    settings: [
      heading(""),
      { id: "video", type: "video", label: "YouTube or Vimeo link" },
      { id: "full_width", type: "checkbox", label: "Full page width", default: false },
      scheme(),
    ],
  },
  {
    type: "spacer",
    name: "Spacer",
    category: "layout",
    enabled_on: { templates: "*" },
    settings: [
      {
        id: "height",
        type: "range",
        label: "Height",
        min: 8,
        max: 160,
        step: 8,
        unit: "px",
        default: 48,
      },
      { id: "divider", type: "checkbox", label: "Show a line", default: false },
      scheme(),
    ],
  },

  {
    type: "featured_blog",
    name: "Blog posts",
    category: "text",
    enabled_on: { templates: "*" },
    settings: [
      heading("From the blog"),
      { id: "blog", type: "blog", label: "Blog", info: "Empty: your first blog." },
      { id: "limit", type: "range", label: "Posts to show", min: 1, max: 9, default: 3 },
      columns(3, 1, 4),
      { id: "show_image", type: "checkbox", label: "Show featured image", default: true },
      { id: "show_date", type: "checkbox", label: "Show date", default: true },
      { id: "show_excerpt", type: "checkbox", label: "Show excerpt", default: true },
      scheme(),
    ],
  },

  // ───────────── Main sections (one per template) ─────────────
  // ───────────── Apps (shown while the app is installed) ─────────────
  {
    type: "product_reviews",
    name: "Product reviews",
    category: "apps",
    requires_app: "reviews",
    enabled_on: { templates: ["product"] },
    limit: 1,
    settings: [
      heading("Customer reviews"),
      {
        id: "page_size",
        type: "range",
        label: "Reviews per page",
        min: 3,
        max: 20,
        default: 5,
      },
      {
        id: "show_breakdown",
        type: "checkbox",
        label: "Show bars for each star rating",
        default: true,
      },
      {
        id: "show_photos",
        type: "checkbox",
        label: "Show customers’ photos above the reviews",
        default: true,
      },
      {
        id: "show_empty",
        type: "checkbox",
        label: "Show the section when there are no reviews yet",
        default: true,
      },
      scheme(),
    ],
  },
  {
    type: "reviews_carousel",
    name: "Reviews carousel",
    category: "apps",
    requires_app: "reviews",
    enabled_on: { templates: "*" },
    settings: [
      heading("What our customers say"),
      {
        id: "limit",
        type: "range",
        label: "Reviews to show",
        min: 3,
        max: 12,
        default: 8,
        info: "Featured reviews first, then the newest with 4 stars and up.",
      },
      columns(3, 1, 4),
      { id: "show_product", type: "checkbox", label: "Show the product", default: true },
      scheme("scheme-2"),
    ],
  },
  {
    type: "main_product",
    name: "Product information",
    category: "main",
    main: "product",
    enabled_on: { templates: ["product"] },
    max_blocks: 28,
    settings: [
      {
        id: "gallery_position",
        type: "select",
        label: "Images on desktop",
        options: o(["left", "Left"], ["right", "Right"]),
        default: "left",
      },
      {
        id: "sticky_info",
        type: "checkbox",
        label: "Keep product info in view while scrolling",
        default: true,
      },
      { id: "show_breadcrumbs", type: "checkbox", label: "Show breadcrumbs", default: true },
      { type: "header", label: "Photos" },
      {
        id: "thumbnails",
        type: "select",
        label: "Thumbnails",
        options: o(["small", "Small, five in a row"], ["large", "Large, four in a row"]),
        default: "small",
      },
      {
        id: "thumbnail_labels",
        type: "checkbox",
        label: "Show photo descriptions on thumbnails",
        default: false,
        info: "Uses each photo's description (alt text), e.g. “Neckline”.",
      },
      {
        id: "sale_badge",
        type: "checkbox",
        label: "Show the discount on the photo (−55%)",
        default: false,
      },
      {
        id: "badge_tags",
        type: "text",
        label: "Show these product tags on the photo",
        default: "",
        max: 200,
        info: "Separate with commas, e.g. “Bestseller, New”. The first tag the product has is shown.",
      },
      {
        id: "caption",
        type: "checkbox",
        label: "Show a caption on the photo",
        default: false,
        info: "From a product tag starting with “caption:”, e.g. “caption:Model is 5'6\" and wears size S”.",
      },
      {
        id: "mobile_swipe",
        type: "checkbox",
        label: "Swipe through photos on phones",
        default: true,
      },
      { id: "zoom", type: "checkbox", label: "Tap a photo to zoom", default: true },
      { type: "header", label: "Buying" },
      {
        id: "sticky_buy_bar",
        type: "checkbox",
        label: "Show a buy bar when the buy buttons scroll out of view",
        default: true,
        info: "Add to cart and Buy it now side by side, at the bottom of the screen.",
      },
      {
        id: "whatsapp_banner",
        type: "checkbox",
        label: "Show a WhatsApp help banner at the top",
        default: true,
        info: "Uses your WhatsApp number (Settings → General). Hidden until it's set.",
      },
      {
        id: "whatsapp_banner_text",
        type: "text",
        label: "WhatsApp banner text",
        default: "Need help choosing? Chat with us on WhatsApp",
        max: 80,
      },
      scheme(),
    ],
    blocks: [
      { type: "vendor", name: "Vendor", limit: 1, settings: [] },
      {
        type: "badge",
        name: "Badge",
        limit: 2,
        settings: [
          { id: "text", type: "text", label: "Text", default: "Made to measure", max: 40 },
          {
            id: "style",
            type: "select",
            label: "Style",
            options: o(["soft", "Soft"], ["solid", "Solid"]),
            default: "soft",
          },
        ],
      },
      {
        type: "title",
        name: "Title",
        limit: 1,
        settings: [
          {
            id: "style",
            type: "select",
            label: "Style",
            options: o(["large", "Large"], ["spaced", "Small capitals, spaced out"]),
            default: "large",
          },
          {
            id: "split_code",
            type: "checkbox",
            label: "Show a product code at the start of the name after it",
            default: false,
            info: "“C 3007 Black Dantel Abaya” shows as “Black Dantel Abaya C 3007”.",
          },
          {
            id: "show_labels",
            type: "checkbox",
            label: "Show product labels above the name",
            default: true,
            info: "Labels such as “Exclusive”, set in Products → Labels.",
          },
        ],
      },
      {
        type: "rating",
        name: "Star rating",
        limit: 1,
        requires_app: "reviews",
        settings: [
          {
            id: "show_count",
            type: "checkbox",
            label: "Show the number of reviews",
            default: true,
          },
          {
            id: "show_empty",
            type: "checkbox",
            label: "Show “No reviews yet” when there are none",
            default: false,
          },
        ],
      },
      {
        type: "price",
        name: "Price",
        limit: 1,
        settings: [
          {
            id: "note",
            type: "text",
            label: "Note beside the price",
            default: "",
            max: 60,
            info: "For example “Loved by our customers”. Shown with five stars.",
          },
          {
            id: "show_savings",
            type: "checkbox",
            label: "Show how much shoppers save on sale items",
            default: false,
            info: "“You save Rs. 3,300 (55%)”",
          },
          {
            id: "price_match",
            type: "checkbox",
            label: "Show a price match promise",
            default: false,
            info: "A line under the price; shoppers tap it to read the policy.",
          },
          {
            id: "price_match_label",
            type: "text",
            label: "Price match label",
            default: "We offer price match",
            max: 60,
            visible_if: [{ id: "price_match", in: [true] }],
          },
          {
            id: "price_match_text",
            type: "richtext",
            label: "Price match policy",
            default:
              "<p>Found this item for less at another authorised store? Send us a link and we'll match the price.</p>",
            visible_if: [{ id: "price_match", in: [true] }],
          },
        ],
      },
      {
        type: "highlights",
        name: "Product highlights",
        limit: 1,
        settings: [
          {
            type: "paragraph",
            label:
              "Small labels such as “Stitched” or “Cotton cambric”, taken from the product's tags.",
          },
          {
            id: "prefix",
            type: "text",
            label: "Tags starting with",
            default: "spec:",
            max: 30,
            info: "A tag “spec:Cotton cambric” shows as “Cotton cambric”. Leave empty to show every tag.",
          },
        ],
      },
      {
        type: "variant_picker",
        name: "Variant picker",
        limit: 1,
        settings: [
          {
            id: "style",
            type: "select",
            label: "Style",
            options: o(["buttons", "Buttons"], ["dropdown", "Dropdown"]),
            default: "buttons",
          },
          {
            id: "size_guide_label",
            type: "text",
            label: "Size guide link label",
            default: "",
            max: 40,
          },
          { id: "size_guide_link", type: "link", label: "Size guide link" },
          {
            id: "size_guide_popup",
            type: "checkbox",
            label: "Open the size guide in a panel on the page",
            default: false,
            info: "Shows the chart and text below; the link above becomes “Read the full size guide”.",
          },
          {
            id: "size_guide_heading",
            type: "text",
            label: "Size guide heading",
            default: "Size guide",
            max: 60,
            visible_if: [{ id: "size_guide_popup", in: [true] }],
          },
          {
            id: "size_guide_chart",
            type: "textarea",
            label: "Size chart",
            default: "",
            max: 2000,
            placeholder: 'Size | Your height | Abaya length\n52" | 4\'11" – 5\'1" | 52 in',
            info: "One row per line, columns split by “|”. The first line is the header.",
            visible_if: [{ id: "size_guide_popup", in: [true] }],
          },
          {
            id: "size_guide_text",
            type: "richtext",
            label: "How to measure",
            default: "",
            visible_if: [{ id: "size_guide_popup", in: [true] }],
          },
          {
            id: "swatches",
            type: "checkbox",
            label: "Show colours as swatches",
            default: false,
            info: "For an option named Colour or Color. Common colour names are recognised.",
          },
          {
            id: "size_note",
            type: "text",
            label: "Note beside the size",
            default: "",
            max: 80,
            info: "e.g. “Relaxed fit — between sizes? Size down”",
          },
        ],
      },
      {
        type: "stock",
        name: "Stock and back-in-stock",
        limit: 1,
        settings: [
          {
            id: "low_stock",
            type: "range",
            label: "Say “Only N left” at or below",
            min: 0,
            max: 10,
            default: 10,
            info: "0 = never. Needs stock tracking on the product.",
          },
          {
            id: "notify",
            type: "checkbox",
            label: "Let shoppers ask to be emailed when a sold-out size is back",
            default: true,
            info: "Requests are listed under Products → Inventory → Back in stock.",
          },
        ],
      },
      {
        type: "offer",
        name: "Offer",
        limit: 1,
        settings: [
          {
            type: "paragraph",
            label:
              "Shows an automatic discount (Discounts) that includes this product, e.g. “Buy any 2, save an extra Rs. 500”. Hidden when there's none.",
          },
          {
            id: "heading",
            type: "text",
            label: "Heading",
            default: "",
            max: 80,
            info: "Leave empty to describe the discount automatically.",
          },
          {
            id: "text",
            type: "text",
            label: "Text",
            default: "Discount applies in cart.",
            max: 160,
          },
          {
            id: "button_label",
            type: "text",
            label: "Button label",
            default: "Add another",
            max: 40,
          },
          {
            id: "button_link",
            type: "link",
            label: "Button link",
            default: "",
            info: "Leave empty to add this item to the cart again.",
          },
        ],
      },
      {
        type: "delivery",
        name: "Delivery estimate",
        limit: 1,
        settings: [
          {
            type: "paragraph",
            label:
              "“Order today, delivered by Tue, 2 Dec” and a bar towards free delivery, from Settings → Shipping.",
          },
          {
            id: "days",
            type: "range",
            label: "Delivery days when the shipping rate has none",
            min: 1,
            max: 14,
            default: 4,
          },
          {
            id: "skip_sundays",
            type: "checkbox",
            label: "Don't deliver on Sundays",
            default: true,
          },
          {
            id: "free_bar",
            type: "checkbox",
            label: "Show progress towards free delivery",
            default: true,
          },
        ],
      },
      {
        type: "steps",
        name: "Steps",
        limit: 1,
        settings: [
          {
            id: "heading",
            type: "text",
            label: "Heading",
            default: "Made for you after you order",
            max: 80,
          },
          { id: "step_1", type: "text", label: "Step 1", default: "You order", max: 30 },
          { id: "step_2", type: "text", label: "Step 2", default: "Cut to your size", max: 30 },
          { id: "step_3", type: "text", label: "Step 3", default: "Sewn & finished", max: 30 },
          { id: "step_4", type: "text", label: "Step 4", default: "Delivered to you", max: 30 },
        ],
      },
      {
        type: "addons",
        name: "Add-ons",
        limit: 1,
        settings: [
          {
            type: "paragraph",
            label:
              "Shows the add-ons that apply to this product (Products → Add-ons), with their prices. Without this block they appear above the buy button.",
          },
          { id: "show_prices", type: "checkbox", label: "Show prices", default: true },
        ],
      },
      {
        type: "choice",
        name: "Choice (no price)",
        limit: 3,
        settings: [
          {
            type: "paragraph",
            label:
              "Older, simpler version of Add-ons: options are set here, for every product using this template, and can't change the price. Prefer Products → Add-ons.",
          },
          { id: "heading", type: "text", label: "Heading", default: "Choose sheila", max: 60 },
          {
            id: "name",
            type: "text",
            label: "Name on the order",
            default: "Sheila",
            max: 60,
          },
          { id: "option_1", type: "text", label: "Option 1", default: "Standard sheila", max: 60 },
          {
            id: "option_1_text",
            type: "text",
            label: "Option 1 detail",
            default: "2.25 yards",
            max: 80,
          },
          {
            id: "option_1_tag",
            type: "text",
            label: "Option 1 label",
            default: "Complimentary",
            max: 30,
          },
          {
            id: "option_2",
            type: "text",
            label: "Option 2",
            default: "Customized sheila",
            max: 60,
          },
          {
            id: "option_2_text",
            type: "text",
            label: "Option 2 detail",
            default: "Your custom size",
            max: 80,
          },
          { id: "option_2_tag", type: "text", label: "Option 2 label", default: "", max: 30 },
          { id: "option_3", type: "text", label: "Option 3", default: "", max: 60 },
          { id: "option_3_text", type: "text", label: "Option 3 detail", default: "", max: 80 },
          { id: "option_3_tag", type: "text", label: "Option 3 label", default: "", max: 30 },
        ],
      },
      {
        type: "buy_buttons",
        name: "Quantity and buy button",
        limit: 1,
        settings: [
          { id: "show_quantity", type: "checkbox", label: "Show quantity", default: true },
          { id: "show_stock", type: "checkbox", label: "Show “In stock”", default: true },
          { id: "show_buy_now", type: "checkbox", label: "Show “Buy it now”", default: false },
          {
            id: "layout",
            type: "select",
            label: "Layout",
            options: o(
              ["standard", "Add to cart first"],
              ["buy_now_first", "Buy it now first, large"],
            ),
            default: "standard",
          },
          {
            id: "buy_now_label",
            type: "text",
            label: "“Buy it now” label",
            default: "Buy it now",
            max: 60,
          },
          {
            id: "buy_now_note",
            type: "text",
            label: "Note under “Buy it now”",
            default: "",
            max: 100,
            info: "Shown after the price, e.g. “pay when it arrives, open the parcel first”.",
          },
        ],
      },
      {
        type: "whatsapp",
        name: "WhatsApp chat",
        limit: 1,
        settings: [
          {
            type: "paragraph",
            label: "Links to your WhatsApp number (Settings → General). Hidden until it's set.",
          },
          {
            id: "label",
            type: "text",
            label: "Label",
            default: "Questions about fit or fabric? Chat with us on WhatsApp",
            max: 100,
          },
          {
            id: "message",
            type: "text",
            label: "First message",
            default: "Hi! I have a question about {{ product.title }}",
            max: 200,
          },
        ],
      },
      {
        type: "feature",
        name: "Feature tile",
        settings: [
          {
            type: "paragraph",
            label: "Tiles next to each other are shown two to a row.",
          },
          { id: "icon", type: "select", label: "Icon", options: ICONS, default: "cash" },
          { id: "title", type: "text", label: "Title", default: "Cash on delivery", max: 60 },
          {
            id: "text",
            type: "text",
            label: "Text",
            default: "Pay when your order arrives",
            max: 120,
          },
        ],
      },
      {
        type: "contact",
        name: "Contact link",
        settings: [
          { id: "label", type: "text", label: "Label", default: "Speak to a stylist", max: 60 },
          { id: "link", type: "link", label: "Link", default: "/pages/contact" },
          { id: "icon", type: "select", label: "Icon", options: ICONS, default: "chat" },
        ],
      },
      {
        type: "description",
        name: "Description",
        limit: 1,
        settings: [
          {
            id: "collapsible",
            type: "checkbox",
            label: "Show as a collapsible tab",
            default: false,
          },
          { id: "heading", type: "text", label: "Tab heading", default: "Description", max: 80 },
          { id: "open", type: "checkbox", label: "Open the tab at first", default: false },
        ],
      },
      {
        type: "complementary",
        name: "Complete the look",
        limit: 1,
        settings: [
          { id: "heading", type: "text", label: "Heading", default: "Complete your look", max: 80 },
          { id: "products", type: "products", label: "Products", max: 4 },
        ],
      },
      {
        type: "text",
        name: "Text",
        settings: [{ id: "text", type: "richtext", label: "Text", default: "<p>Text block</p>" }],
      },
      {
        type: "collapsible",
        name: "Collapsible tab",
        settings: [
          {
            id: "heading",
            type: "text",
            label: "Heading",
            default: "Shipping and returns",
            max: 120,
          },
          {
            id: "icon",
            type: "select",
            label: "Icon",
            options: [{ value: "none", label: "None" }, ...ICONS],
            default: "none",
          },
          {
            id: "content",
            type: "richtext",
            label: "Content",
            default: "<p>Delivered in 3–5 working days.</p>",
          },
          { id: "open", type: "checkbox", label: "Open at first", default: false },
        ],
      },
      {
        type: "icon_text",
        name: "Icon with text",
        settings: [
          { id: "icon", type: "select", label: "Icon", options: ICONS, default: "truck" },
          {
            id: "text",
            type: "text",
            label: "Text",
            default: "Free delivery over Rs 3,000",
            max: 120,
          },
        ],
      },
      { type: "share", name: "Share", limit: 1, settings: [] },
    ],
    preset: {
      blocks: [
        { type: "vendor" },
        { type: "title" },
        { type: "price" },
        { type: "variant_picker" },
        { type: "buy_buttons" },
        { type: "description" },
      ],
    },
  },
  {
    type: "main_collection",
    name: "Product grid",
    category: "main",
    main: "collection",
    enabled_on: { templates: ["collection"] },
    settings: [
      {
        id: "layout",
        type: "select",
        label: "Heading layout",
        options: o(
          ["classic", "Title on the left"],
          ["centered", "Centered title, short description with “Read more”"],
        ),
        default: "classic",
      },
      { id: "show_description", type: "checkbox", label: "Show the description", default: true },
      { id: "show_sort", type: "checkbox", label: "Show sorting", default: true },
      {
        id: "per_page",
        type: "range",
        label: "Products per page",
        min: 8,
        max: 48,
        step: 4,
        default: 24,
      },
      columns(4, 2, 5),
      scheme(),
    ],
  },
  {
    type: "main_list_collections",
    name: "Collections list page",
    category: "main",
    main: "list_collections",
    enabled_on: { templates: ["list_collections"] },
    settings: [heading("Collections"), columns(3), scheme()],
  },
  {
    type: "main_cart",
    name: "Cart items",
    category: "main",
    main: "cart",
    enabled_on: { templates: ["cart"] },
    settings: [heading("Your cart"), scheme()],
  },
  {
    type: "main_search",
    name: "Search results",
    category: "main",
    main: "search",
    enabled_on: { templates: ["search"] },
    settings: [columns(4, 2, 5), scheme()],
  },
  {
    type: "main_page",
    name: "Page content",
    category: "main",
    main: "page",
    enabled_on: { templates: ["page"] },
    settings: [
      {
        id: "width",
        type: "select",
        label: "Width",
        options: o(["narrow", "Narrow"], ["wide", "Wide"]),
        default: "narrow",
      },
      scheme(),
    ],
  },
  {
    type: "main_blog",
    name: "Blog posts list",
    category: "main",
    main: "blog",
    enabled_on: { templates: ["blog"] },
    settings: [
      {
        id: "layout",
        type: "select",
        label: "Layout",
        options: o(["grid", "Grid"], ["list", "List"]),
        default: "grid",
      },
      columns(3, 1, 4),
      {
        id: "per_page",
        type: "range",
        label: "Posts per page",
        min: 4,
        max: 24,
        step: 2,
        default: 12,
      },
      { id: "show_image", type: "checkbox", label: "Show featured image", default: true },
      { id: "show_date", type: "checkbox", label: "Show date", default: true },
      { id: "show_author", type: "checkbox", label: "Show author", default: false },
      { id: "show_excerpt", type: "checkbox", label: "Show excerpt", default: true },
      { id: "show_tags", type: "checkbox", label: "Show tag filter", default: true },
      scheme(),
    ],
  },
  {
    type: "main_article",
    name: "Blog post",
    category: "main",
    main: "article",
    enabled_on: { templates: ["article"] },
    settings: [
      { id: "show_image", type: "checkbox", label: "Show featured image", default: true },
      { id: "show_date", type: "checkbox", label: "Show date", default: true },
      { id: "show_author", type: "checkbox", label: "Show author", default: true },
      { id: "show_tags", type: "checkbox", label: "Show tags", default: true },
      { id: "show_share", type: "checkbox", label: "Show share links", default: true },
      {
        id: "width",
        type: "select",
        label: "Width",
        options: o(["narrow", "Narrow"], ["wide", "Wide"]),
        default: "narrow",
      },
      scheme(),
    ],
  },
  {
    type: "main_404",
    name: "Page not found",
    category: "main",
    main: "not_found",
    enabled_on: { templates: ["not_found"] },
    settings: [
      heading("Page not found"),
      {
        id: "text",
        type: "textarea",
        label: "Text",
        default: "The page you’re looking for doesn’t exist or is no longer available.",
        max: 300,
      },
      scheme(),
    ],
  },
];

// Every section can carry its own CSS, scoped to it.
for (const d of SECTION_DEFS.filter((x) => x.type !== "custom_code"))
  d.settings.push(
    { type: "header", label: "Advanced" },
    {
      id: "custom_css",
      type: "css",
      label: "Custom CSS",
      info: "Applies to this section only. Example: h2 { letter-spacing: 0.1em; } — use :scope for the section itself.",
    },
  );

export const SECTIONS: Record<string, SectionDef> = Object.fromEntries(
  SECTION_DEFS.map((d) => [d.type, d]),
);

/** The main section type of each template. */
export const MAIN_SECTION: Partial<Record<TemplateKey, string>> = Object.fromEntries(
  SECTION_DEFS.filter((d) => d.main).map((d) => [d.main!, d.type]),
);

/** Whether an app's section or block may be offered and shown (always true for theme ones). */
export function appAllows(
  def: { requires_app?: string },
  installedApps: readonly string[],
): boolean {
  return !def.requires_app || installedApps.includes(def.requires_app);
}

export function canAddTo(
  def: SectionDef,
  where: { group: GroupKey } | { template: TemplateKey },
): boolean {
  if (def.main) return false;
  if ("group" in where) return "group" in def.enabled_on && def.enabled_on.group === where.group;
  if (!("templates" in def.enabled_on)) return false;
  return def.enabled_on.templates === "*" || def.enabled_on.templates.includes(where.template);
}
