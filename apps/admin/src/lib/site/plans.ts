import { REVIEW_REQUEST_ALLOWANCE } from "@cartforge/types";
/**
 * Pricing plans shown on the site. Billing isn't live yet: every plan is free
 * for now. Prices are in US dollars; change them here.
 */
export const FREE_PLANS = true;
/** Yearly billing discount (shown as "save 25%"). */
export const YEARLY_DISCOUNT = 0.25;

/** Whole dollars without cents, e.g. "$19". */
export const money = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n % 1 ? 2 : 0,
  }).format(n);

export interface Plan {
  key: string;
  name: string;
  /** Per month, billed monthly. */
  monthly: number;
  /** Who it's for, under the name. */
  audience: string;
  blurb: string;
  highlight?: boolean;
  /** The line above the feature list. */
  lead: string;
  features: string[];
}

export const PLANS: Plan[] = [
  {
    key: "starter",
    name: "Starter",
    monthly: 19,
    audience: "For solo founders & first stores",
    blurb: "Everything you need to open your store and start selling.",
    lead: "Everything included to launch:",
    features: [
      "Online store with 4 responsive themes",
      "Unlimited products, variants & paid add-ons",
      "Stripe, Safepay, JazzCash, Easypaisa & COD",
      "Discount codes and the free Reviews app",
      "2 staff accounts & automatic SSL",
    ],
  },
  {
    key: "growth",
    name: "Growth",
    monthly: 49,
    audience: "For growing brands selling regionally",
    blurb: "For growing brands selling in more places.",
    highlight: true,
    lead: "Everything in Starter, plus:",
    features: [
      "Sell in 3 markets with local currencies & .99 rounding",
      "Scheduled sales & automatic discounts",
      "Custom sections & custom HTML/CSS",
      "5 staff accounts with scoped roles",
    ],
  },
  {
    key: "scale",
    name: "Scale",
    monthly: 149,
    audience: "For high-volume brands & larger teams",
    blurb: "For high-volume businesses and larger teams.",
    lead: "Everything in Growth, plus:",
    features: [
      "Unlimited markets in any currency",
      "15 staff accounts with role permissions",
      "Priority support",
    ],
  },
];

/** The comparison table under the plans. `true` = included, string = limit. */
export const COMPARISON: { group: string; rows: [string, ...(boolean | string)[]][] }[] = [
  {
    group: "Storefront & themes",
    rows: [
      ["Online store & 4 responsive themes", true, true, true],
      ["Drag-and-drop editor with 25+ sections", true, true, true],
      ["Custom sections & custom HTML/CSS", false, true, true],
      ["Blog, content pages & your own domain with SSL", true, true, true],
    ],
  },
  {
    group: "Selling & built-in apps",
    rows: [
      ["Products, variants & paid add-ons", "Unlimited", "Unlimited", "Unlimited"],
      ["Reviews app", true, true, true],
      ["Inventory, stock history & checkout stock hold", true, true, true],
      ["Markets (currencies & price rounding)", "1", "3", "Unlimited"],
      ["Shipping & tax rules by region", true, true, true],
    ],
  },
  {
    group: "Payments & fees",
    rows: [
      ["ShopsYard transaction fee", "0%", "0%", "0%"],
      ["Stripe cards, Apple Pay & Google Pay", true, true, true],
      ["Safepay, JazzCash, Easypaisa & cash on delivery", true, true, true],
    ],
  },
  {
    group: "Marketing & promotions",
    rows: [
      ["Discount codes (order, products, buy X get Y, shipping)", true, true, true],
      ["Automatic discounts & scheduled sales", false, true, true],
      [
        "Review request emails a month",
        String(REVIEW_REQUEST_ALLOWANCE.starter),
        String(REVIEW_REQUEST_ALLOWANCE.growth),
        REVIEW_REQUEST_ALLOWANCE.scale!.toLocaleString("en"),
      ],
    ],
  },
  {
    group: "Team & support",
    rows: [
      ["Staff accounts", "2", "5", "15"],
      ["Roles, permissions & two-step sign-in", true, true, true],
      ["Support", "Email", "Email", "Priority"],
    ],
  },
];

export const PRICING_FAQ: { q: string; a: string }[] = [
  {
    q: "Is ShopsYard Cloud really free right now?",
    a: "Yes. Right now, every Cloud plan is free. We'll tell you well before billing starts, so you can choose Starter, Growth or Scale then.",
  },
  {
    q: "Are there any ShopsYard transaction fees?",
    a: "No. ShopsYard takes 0% on every plan. You only pay your provider's standard rates for Stripe, Safepay, JazzCash or Easypaisa, and nothing on cash on delivery or bank transfer.",
  },
  {
    q: "Do I need a credit card to start?",
    a: "No. Create your store with just your email and a password.",
  },
  {
    q: "Which payment methods can my customers use?",
    a: "Cards, Apple Pay and Google Pay through Stripe; Safepay, JazzCash and Easypaisa for stores selling in PKR; plus bank transfer, wallet or Raast transfer, and cash on delivery. You choose which ones to offer.",
  },
  {
    q: "Can I sell in more than one currency?",
    a: "Yes. Markets let you sell in other countries with their own currency, prices, rounding, payment methods, shipping and taxes.",
  },
  {
    q: "Can I use my own domain?",
    a: "Yes. Connect a domain you own and ShopsYard sets up HTTPS for it, or start with a free store address and add your domain later.",
  },
  {
    q: "Can I change plans or export my store later?",
    a: "Yes, at any time. Your store, products and orders stay exactly as they are, and you can export products, customers, orders and inventory as CSV whenever you like.",
  },
  {
    q: "What's the difference between Cloud and Self-hosted?",
    a: "It's the same platform. Cloud is a subscription: we host it, keep it secure and update it for you. Self-hosted is a one-time license: you get your own standalone installation and run it on your own server, with full control over infrastructure and data.",
  },
];

/**
 * The self-hosted edition: a one-time license. PLACEHOLDER price and terms:
 * set your real price, what updates and support include, and how many
 * installations a license covers.
 */
export const LICENSE = {
  price: 499,
  name: "Self-hosted license",
  blurb: "The complete ShopsYard platform, with its full source code, paid once.",
  features: [
    "Every ShopsYard feature: store, checkout, payments, orders and more",
    "The full source code, yours to change and extend",
    "Runs on your own server with your own database",
    "Completely separate from ShopsYard: no account, no dependency on us",
    "Unlimited products, orders and staff accounts",
    "One production installation",
    "Installation guide and operations runbook",
    "12 months of platform updates",
  ],
};

/** Cloud vs self-hosted, for the comparison tables. */
export const EDITION_COMPARISON: [string, string, string][] = [
  ["How you pay", "Monthly or yearly subscription", "One-time license"],
  ["Who hosts it", "We do", "You do, on your own server"],
  ["Database", "Run by ShopsYard", "Your own database"],
  ["Source code", "Not included", "Full source code, yours to change"],
  [
    "Changes and custom features",
    "Themes, settings and custom sections",
    "Anything: change the code itself",
  ],
  ["Updates", "Automatic", "You choose when to install them"],
  ["Servers and backups", "Handled for you", "You manage them"],
  ["Infrastructure and data", "Hosted by ShopsYard", "Fully under your control, separate from us"],
  ["Technical skills needed", "None", "Basic server administration"],
  ["Best for", "Merchants who want to focus on selling", "Teams that want full ownership"],
];
