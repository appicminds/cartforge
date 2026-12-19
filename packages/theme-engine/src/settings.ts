import type { Field } from "./fields";

/**
 * Theme-wide settings (PRD §11.1): typography, layout, buttons, product cards,
 * branding and social links, grouped as the editor shows them. Colors live in
 * color schemes (below) that each section picks from.
 */
export interface SettingsGroup {
  key: string;
  name: string;
  settings: Field[];
}

const o = (...pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));

export const GLOBAL_SETTINGS: SettingsGroup[] = [
  {
    key: "colors",
    name: "Colors",
    settings: [
      {
        id: "primary_color",
        type: "color",
        label: "Brand color",
        default: "#1f3a33",
        info: "Buttons, links and highlights use it, and the color schemes are built from it.",
      },
      {
        id: "auto_schemes",
        type: "checkbox",
        label: "Build color schemes from the brand color",
        default: true,
        info: "Turn off to choose every color yourself.",
      },
      { id: "sale_color", type: "color", label: "Sale price and badge", default: "#a1271b" },
    ],
  },
  {
    key: "typography",
    name: "Typography",
    settings: [
      { id: "heading_font", type: "font", label: "Heading font", default: "serif" },
      { id: "body_font", type: "font", label: "Body font", default: "sans" },
      {
        id: "base_size",
        type: "range",
        label: "Body text size",
        min: 14,
        max: 20,
        unit: "px",
        default: 16,
      },
      {
        id: "heading_weight",
        type: "select",
        label: "Heading weight",
        options: o(
          ["300", "Light"],
          ["400", "Regular"],
          ["500", "Medium"],
          ["600", "Semi-bold"],
          ["700", "Bold"],
        ),
        default: "600",
      },
      {
        id: "body_weight",
        type: "select",
        label: "Body text weight",
        options: o(["300", "Light"], ["400", "Regular"]),
        default: "400",
        info: "Light suits elegant sans fonts such as Montserrat at larger sizes.",
      },
      {
        id: "heading_case",
        type: "select",
        label: "Heading letters",
        options: o(["normal", "As typed"], ["uppercase", "UPPERCASE"]),
        default: "normal",
      },
    ],
  },
  {
    key: "layout",
    name: "Layout",
    settings: [
      {
        id: "max_width",
        type: "range",
        label: "Page width",
        min: 960,
        max: 1600,
        step: 40,
        unit: "px",
        default: 1280,
      },
      {
        id: "section_spacing",
        type: "select",
        label: "Space between sections",
        options: o(
          ["compact", "Compact"],
          ["comfortable", "Comfortable"],
          ["spacious", "Spacious"],
        ),
        default: "comfortable",
      },
    ],
  },
  {
    key: "buttons",
    name: "Buttons",
    settings: [
      {
        id: "button_radius",
        type: "range",
        label: "Corner radius",
        min: 0,
        max: 40,
        unit: "px",
        default: 6,
        info: "40 = pill shape",
      },
      {
        id: "button_style",
        type: "select",
        label: "Style",
        options: o(["solid", "Solid"], ["outline", "Outline"]),
        default: "solid",
      },
    ],
  },
  {
    key: "product_cards",
    name: "Product cards",
    settings: [
      {
        id: "card_image_ratio",
        type: "select",
        label: "Image shape",
        options: o(
          ["square", "Square"],
          ["portrait", "Portrait"],
          ["tall", "Tall"],
          ["landscape", "Landscape"],
        ),
        default: "portrait",
      },
      {
        id: "card_image_fit",
        type: "select",
        label: "Image fit",
        options: o(["cover", "Fill the frame"], ["contain", "Show the whole image"]),
        default: "cover",
      },
      {
        id: "card_second_image",
        type: "checkbox",
        label: "Show the second image on hover",
        default: true,
      },
      {
        id: "card_text_align",
        type: "select",
        label: "Text alignment",
        options: o(["left", "Left"], ["center", "Center"]),
        default: "left",
      },
      { id: "card_show_vendor", type: "checkbox", label: "Show vendor", default: false },
      { id: "card_sale_badge", type: "checkbox", label: "Show “Sale” badge", default: true },
      {
        id: "card_sale_badge_style",
        type: "select",
        label: "Sale badge shows",
        options: o(["percent", "The discount (−20%)"], ["text", "“Sale”"]),
        default: "percent",
      },
      {
        id: "card_sale_badge_position",
        type: "select",
        label: "Sale badge position",
        options: o(
          ["image", "On the image"],
          ["price", "Beside the price"],
          ["inline", "In the price line"],
        ),
        default: "image",
        info: "Beside the price shows a “50% off” label under the prices. In the price line adds “50% OFF” as plain text after the old price.",
      },
      {
        id: "sale_badge_tone",
        type: "select",
        label: "Sale badge color",
        options: o(["solid", "Solid sale color"], ["soft", "Soft (light tint)"]),
        default: "solid",
        info: "Soft keeps sale labels quiet: a pale tint of the sale color with the text in it.",
      },
      {
        id: "card_labels",
        type: "checkbox",
        label: "Show product labels",
        default: true,
        info: "Labels such as “Exclusive” or “New to sale”, set in Products → Labels.",
      },
      {
        id: "card_label_position",
        type: "select",
        label: "Label position",
        options: o(
          ["top_left", "Top left of the photo"],
          ["bottom", "Bottom of the photo, centered"],
        ),
        default: "top_left",
        visible_if: [{ id: "card_labels", in: [true] }],
      },
      {
        id: "label_shape",
        type: "select",
        label: "Label shape",
        options: o(["pill", "Rounded"], ["square", "Square corners"]),
        default: "pill",
        visible_if: [{ id: "card_labels", in: [true] }],
      },
      {
        id: "card_quick_add",
        type: "checkbox",
        label: "Quick add to bag",
        default: true,
        info: "A bag button on each product: shoppers pick a size in a panel and add it without leaving the page.",
      },
      {
        id: "card_show_rating",
        type: "checkbox",
        label: "Show star ratings",
        default: true,
        info: "Needs the Reviews app. Products without reviews show no stars.",
      },
    ],
  },
  {
    key: "branding",
    name: "Logo and favicon",
    settings: [
      { type: "paragraph", label: "The logo is set in the Header section." },
      {
        id: "favicon",
        type: "image",
        label: "Favicon",
        info: "Square image, at least 64 × 64 px.",
      },
    ],
  },
  {
    key: "checkout",
    name: "Cart and checkout",
    settings: [
      {
        id: "cart_type",
        type: "select",
        label: "Cart type",
        options: o(["drawer", "Drawer (slides in from the side)"], ["page", "Page"]),
        default: "page",
        info: "Drawer: the bag icon and Add to cart open a side cart; the cart page stays at /cart.",
      },
      {
        id: "checkout_trust",
        type: "text",
        label: "Reassurance line",
        default: "Secure checkout",
        max: 120,
        info: "Under the order summary in the cart and at checkout, e.g. “Secure checkout · 7-day exchanges and returns”. Each part between “·” is a line of its own at checkout.",
      },
      {
        id: "checkout_policy_link",
        type: "link",
        label: "Returns policy link",
        placeholder: "/pages/returns",
        info: "Adds “View policy →” next to the returns line at checkout.",
      },
      {
        id: "checkout_help",
        type: "checkbox",
        label: "Show “Need help?” in the checkout header",
        default: true,
        info: "Links to your WhatsApp number (Settings → General), else your contact email.",
      },
    ],
  },
  {
    key: "custom_css",
    name: "Custom CSS",
    settings: [
      {
        type: "paragraph",
        label: "CSS for the whole store. Each section also has its own Custom CSS box.",
      },
      { id: "custom_css", type: "css", label: "Custom CSS" },
    ],
  },
  {
    key: "social",
    name: "Social media",
    settings: [
      {
        id: "social_instagram",
        type: "link",
        label: "Instagram",
        placeholder: "https://instagram.com/yourstore",
      },
      {
        id: "social_facebook",
        type: "link",
        label: "Facebook",
        placeholder: "https://facebook.com/yourstore",
      },
      {
        id: "social_tiktok",
        type: "link",
        label: "TikTok",
        placeholder: "https://tiktok.com/@yourstore",
      },
      {
        id: "social_youtube",
        type: "link",
        label: "YouTube",
        placeholder: "https://youtube.com/@yourstore",
      },
      {
        id: "social_x",
        type: "link",
        label: "X (Twitter)",
        placeholder: "https://x.com/yourstore",
      },
      {
        id: "social_whatsapp",
        type: "link",
        label: "WhatsApp",
        placeholder: "https://wa.me/923001234567",
      },
    ],
  },
  {
    key: "seo",
    name: "Search engines",
    settings: [
      {
        type: "paragraph",
        label:
          "How the home page shows in Google. Products, collections and categories use their own SEO fields.",
      },
      {
        id: "seo_home_title",
        type: "text",
        label: "Home page title",
        default: "",
        max: 70,
        info: "Leave empty to use the store name. About 50–60 characters.",
      },
      {
        id: "seo_home_description",
        type: "textarea",
        label: "Home page description",
        default: "",
        max: 320,
        info: "One or two sentences about what you sell. About 150–160 characters.",
      },
      {
        id: "google_site_verification",
        type: "text",
        label: "Google Search Console verification code",
        default: "",
        max: 120,
        info: "In Search Console choose “HTML tag” and paste the content value, e.g. “abc123…”.",
      },
    ],
  },
  {
    key: "coming_soon",
    name: "Coming soon page",
    settings: [
      {
        type: "paragraph",
        label:
          "Shown to shoppers while coming-soon mode is on (Settings → Coming soon). The logo, colors and fonts come from the theme; the opening date and password from Settings.",
      },
      {
        id: "cs_layout",
        type: "select",
        label: "Layout",
        default: "collage",
        options: [
          { value: "collage", label: "Product photos around the text" },
          { value: "split", label: "Image beside the text" },
          { value: "full", label: "Text over a full-screen image" },
          { value: "minimal", label: "Text only" },
        ],
      },
      { id: "cs_image", type: "image", label: "Image" },
      { id: "cs_eyebrow", type: "text", label: "Small heading", default: "Coming soon", max: 40 },
      {
        id: "cs_heading",
        type: "text",
        label: "Heading",
        default: "Something beautiful is on its way",
        max: 90,
      },
      {
        id: "cs_text",
        type: "textarea",
        label: "Text",
        default:
          "We're putting the finishing touches on our new store. Leave your email and be the first to know when we open.",
        max: 400,
      },
      {
        id: "cs_countdown",
        type: "checkbox",
        label: "Show a countdown to the opening date",
        default: true,
      },
      { id: "cs_signup", type: "checkbox", label: "Show email signup", default: true },
      {
        id: "cs_signup_button",
        type: "text",
        label: "Signup button",
        default: "Notify me",
        max: 30,
      },
      {
        id: "cs_social",
        type: "checkbox",
        label: "Show social and WhatsApp links",
        default: true,
        info: "Links come from Social media above; WhatsApp from Settings → General.",
      },
    ],
  },
];

export const GLOBAL_FIELDS: Field[] = GLOBAL_SETTINGS.flatMap((g) => g.settings);

/** A named palette; each section chooses one. */
export interface ColorScheme {
  id: string;
  name: string;
  background: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  accent_text: string;
  border: string;
}

export const SCHEME_FIELDS: { id: Exclude<keyof ColorScheme, "id" | "name">; label: string }[] = [
  { id: "background", label: "Background" },
  { id: "surface", label: "Cards and panels" },
  { id: "text", label: "Text" },
  { id: "muted", label: "Secondary text" },
  { id: "accent", label: "Buttons and links" },
  { id: "accent_text", label: "Button text" },
  { id: "border", label: "Borders" },
];

export const MAX_SCHEMES = 8;
