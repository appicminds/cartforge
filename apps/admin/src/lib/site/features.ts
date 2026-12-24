import {
  BadgePercent,
  Banknote,
  BookOpen,
  CalendarClock,
  ChartNoAxesColumn,
  Coins,
  CreditCard,
  FileDown,
  FileText,
  Gift,
  Globe,
  Hash,
  KeyRound,
  Layers,
  LayoutTemplate,
  ListTree,
  Lock,
  Menu,
  Package,
  PackageCheck,
  RefreshCcw,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Star,
  Tag,
  Ticket,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { FaqItem } from "@/components/site/faq";
import type { CtaStep } from "@/components/site/final-cta";

/**
 * Copy for the six feature pages ("Feature Page 1–6" in Figma). Every claim
 * here must match what the product does today: see docs/MARKETING-SITE.md →
 * "No invented proof".
 */

export type FeatureKey =
  | "store-builder"
  | "sell-online"
  | "payments"
  | "sell-internationally"
  | "marketing"
  | "run-your-business";

interface Link {
  label: string;
  href: string;
}

export interface FeaturePageData {
  key: FeatureKey;
  meta: { title: string; description: string };
  hero: {
    pill: string;
    /** First line, then the second line's plain start and its highlighted end. */
    title: [string, string, string];
    lede: string;
    primary: Link;
    secondary: Link;
    proof: string[];
  };
  metrics: {
    eyebrow: string;
    title: string;
    items: { value: string; title: string; text: string }[];
  };
  grid: {
    id?: string;
    eyebrow: string;
    title: string;
    text: string;
    items: { icon: LucideIcon; title: string; text: string }[];
  };
  deck: {
    eyebrow: string;
    title: string;
    tabs: { title: string; text: string }[];
    /** Browser bar: address and label. */
    url: string;
    label: string;
    builtInTitle: string;
    builtIn: { title: string; text: string }[];
  };
  options: {
    eyebrow: string;
    title: string;
    text: string;
    items: [Option, Option];
  };
  faq: { eyebrow: string; title: string; text: string; items: FaqItem[] };
  cta: { eyebrow: string; title: [string, string]; text: string; steps: CtaStep[] };
}

interface Option {
  tag: string;
  title: string;
  text: string;
}

const SIGNUP = "/signup";

export const STORE_BUILDER: FeaturePageData = {
  key: "store-builder",
  meta: {
    title: "Store builder",
    description:
      "Design your online store with zero code: 4 responsive themes, 25+ drag-and-drop sections, brand color schemes and a live desktop and phone preview.",
  },
  hero: {
    pill: "Store builder · 4 themes included",
    title: ["Design your store.", "Zero code. ", "Launch fast."],
    lede: "Pick from 4 responsive themes, customize 25+ drag-and-drop sections, and preview mobile and desktop live.",
    primary: { label: "Build your store free", href: SIGNUP },
    secondary: { label: "Browse themes", href: "/#themes" },
    proof: ["4 themes included", "25+ section types", "No credit card required"],
  },
  metrics: {
    eyebrow: "Built into every theme",
    title: "Fast storefronts built to convert from day one",
    items: [
      {
        value: "25+",
        title: "Drag-and-drop section types",
        text: "Image banners, slideshows, collection lists, testimonials, FAQs, comparison tables and custom code blocks.",
      },
      {
        value: "4",
        title: "Responsive themes",
        text: "Switch between Foundry, Noor, Bazaar and Minimal without touching your product data.",
      },
      {
        value: "0",
        title: "Page-builder apps needed",
        text: "Countdowns, testimonials, FAQs and custom layouts are sections already. Hosting and SSL are handled for you.",
      },
    ],
  },
  grid: {
    id: "templates",
    eyebrow: "Creativity meets commerce",
    title: "Design a storefront that feels uniquely yours, with zero code",
    text: "Switch themes freely without losing products, build color schemes from one brand color, and arrange every section visually.",
    items: [
      {
        icon: LayoutTemplate,
        title: "4 responsive themes",
        text: "Pick Foundry, Noor, Bazaar or Minimal and switch any time while your catalog stays intact.",
      },
      {
        icon: Layers,
        title: "25+ drag-and-drop sections",
        text: "Arrange image banners, slideshows, featured collections, FAQs and comparison tables in minutes.",
      },
      {
        icon: SlidersHorizontal,
        title: "Brand color schemes",
        text: "Pick one brand color and ShopsYard builds balanced Light, Soft and Brand color schemes from it.",
      },
      {
        icon: Smartphone,
        title: "Live desktop & phone preview",
        text: "Check spacing and type on desktop and phone before you publish.",
      },
      {
        icon: BookOpen,
        title: "Page templates",
        text: "Give a flagship product, a seasonal collection or a landing page its own layout.",
      },
      {
        icon: Menu,
        title: "Menus & announcement bars",
        text: "Organize header menus, rotating announcements and multi-column footers visually, plus custom code blocks.",
      },
    ],
  },
  deck: {
    eyebrow: "Live section customization",
    title: "Every surface tailored to your catalog",
    tabs: [
      {
        title: "Visual section editor",
        text: "Reorder announcement bars, headers, featured collections, testimonials and rich text with an instant live preview.",
      },
      {
        title: "Dynamic values",
        text: "Show product, collection and blog details in headings and text, so one template fits every page it's used on.",
      },
      {
        title: "Desktop & phone parity",
        text: "Switch between desktop and phone previews in one click before you hit Publish.",
      },
    ],
    url: "shopsyard.com/admin/online-store/editor",
    label: "Theme editor",
    builtInTitle: "Plus everything built in, right out of the box",
    builtIn: [
      {
        title: "Responsive mobile design",
        text: "Every theme and section adapts to phones, tablets and wide desktops.",
      },
      {
        title: "Built-in SEO structure",
        text: "Clean URL handles, page titles and descriptions, social share cards and an automatic sitemap.",
      },
      {
        title: "Collection & search pages",
        text: "Storefront search plus collection sorting by featured, newest, name or price.",
      },
      {
        title: "Draft & publish",
        text: "Work on a theme in draft without affecting live shoppers until you hit Publish.",
      },
      {
        title: "Zero third-party builder apps",
        text: "No monthly page-builder plugins needed for FAQs, comparison tables or custom layouts.",
      },
    ],
  },
  options: {
    eyebrow: "Flexible by design",
    title: "Choose no-code speed or custom HTML/CSS control",
    text: "Start visually today and drop in custom markup whenever your design team wants pixel-exact layouts.",
    items: [
      {
        tag: "Opt /01 · Visual editor",
        title: "Start with a theme & 25+ sections",
        text: "Launch a polished storefront in minutes with preset typography, brand color schemes and drag-and-drop sections.",
      },
      {
        tag: "Opt /02 · Custom code",
        title: "Extend with custom HTML/CSS",
        text: "Drop your own HTML and CSS into any page as a section. Your store stays managed and hosted with zero server setup.",
      },
    ],
  },
  faq: {
    eyebrow: "Store builder FAQ",
    title: "Questions about building your store",
    text: "Clear answers about themes, the section editor, color schemes and custom code.",
    items: [
      {
        q: "Do I lose products or URLs if I switch themes later?",
        a: "No. Your products, collections, reviews, menus and store URLs live separately from the theme, so switching themes never breaks your catalog.",
      },
      {
        q: "Can I edit colors, fonts, and sections without coding?",
        a: "Yes. Enter one brand color to build Light, Soft and Brand color schemes, pick your fonts, then drag 25+ sections into place with a live desktop and phone preview.",
      },
      {
        q: "Are all 4 themes included in every plan?",
        a: "Yes. Foundry, Noor, Bazaar and Minimal come with every plan, and you can customize, duplicate and switch between them any time.",
      },
      {
        q: "Can developers add custom HTML or CSS?",
        a: "Yes. The Custom code section takes your own HTML and CSS. The CSS only affects that section, so it can't break the rest of the theme.",
      },
      {
        q: "Do changes affect live shoppers before I publish?",
        a: "No. You edit a draft and preview it privately. Shoppers only see your changes once you publish.",
      },
      {
        q: "Can I give specific products or collections their own template?",
        a: "Yes. Create another template for a page type and assign it to the products, collections or pages that should use it.",
      },
    ],
  },
  cta: {
    eyebrow: "Design in minutes",
    title: ["Your new theme", "could be live today"],
    text: "Pick a responsive theme, customize 25+ sections, and preview mobile and desktop live.",
    steps: [
      { title: "Pick a theme", href: "/#themes" },
      { title: "Arrange your sections", href: "/store-builder#templates" },
      { title: "Publish & share your store link" },
    ],
  },
};

export const SELL_ONLINE: FeaturePageData = {
  key: "sell-online",
  meta: {
    title: "Sell online",
    description:
      "List your catalog, track stock and sell: variants, profit margins, paid add-ons, 3-level categories, a free Reviews app and stock held during checkout.",
  },
  hero: {
    pill: "Sell online · catalog, stock & checkout",
    title: ["List your catalog.", "Track stock. ", "Sell fast."],
    lede: "Create variants, track profit margins, offer paid add-ons, collect reviews with the free Reviews app, and hold stock during checkout.",
    primary: { label: "Start selling free", href: SIGNUP },
    secondary: { label: "See payments", href: "/payments" },
    proof: ["Free Reviews app", "Stock held at checkout", "3-level categories"],
  },
  metrics: {
    eyebrow: "Built for high conversion",
    title: "Catalog, inventory & checkout engineered to sell",
    items: [
      {
        value: "$0",
        title: "For product reviews",
        text: "Star ratings, photo reviews and review-request emails come with the Reviews app, free on every plan.",
      },
      {
        value: "15 min",
        title: "Default checkout stock hold",
        text: "Stock is held while a shopper checks out, so popular drops never oversell. Set anywhere from 5 to 120 minutes.",
      },
      {
        value: "3",
        title: "Levels of categories",
        text: "Organize deep catalogs (Women → Festive → Embroidered) and filter stock by Low or Out of stock.",
      },
    ],
  },
  grid: {
    eyebrow: "Merchandising & stock control",
    title: "Everything you need to showcase products and convert buyers",
    text: "Manage variants, see your profit margins, build trust with reviews, and protect limited drops from overselling.",
    items: [
      {
        icon: Package,
        title: "Unlimited variants & options",
        text: "Combine sizes, colors and fabrics with their own SKUs, barcodes, prices and weights on every product.",
      },
      {
        icon: ChartNoAxesColumn,
        title: "Profit & margin math",
        text: "Enter price, compare-at price and cost per item to see your exact profit and margin before launch.",
      },
      {
        icon: Star,
        title: "Free Reviews app",
        text: "Show star ratings and photo reviews on product pages and in Google search results.",
      },
      {
        icon: Gift,
        title: "Paid product add-ons",
        text: "Raise order value with gift wrap, tailoring or priority packing, chosen right on the product page.",
      },
      {
        icon: ListTree,
        title: "3-level nested categories",
        text: "Build clean storefront navigation trees and filter inventory by All, Low stock or Out of stock.",
      },
      {
        icon: Lock,
        title: "Checkout stock hold",
        text: "Stock is reserved while a shopper pays, so two buyers never claim the last unit.",
      },
    ],
  },
  deck: {
    eyebrow: "Inventory & customer trust",
    title: "Every detail your buyers check before clicking Buy",
    tabs: [
      {
        title: "Reviews & social proof",
        text: "Star ratings appear under your product title and in Google search results, at $0 extra a month.",
      },
      {
        title: "3-level nested categories",
        text: "Organize deep catalogs cleanly (Women → Festive → Embroidered pret) for fast storefront discovery.",
      },
      {
        title: "Low-stock alerts & back in stock",
        text: "Filter Low and Out of stock items in the admin, and let shoppers ask to be emailed when a sold-out size is back.",
      },
    ],
    url: "shopsyard.com/admin/products",
    label: "Product editor",
    builtInTitle: "Everything needed to manage your catalog at scale",
    builtIn: [
      {
        title: "Unlimited products & variants",
        text: "Sizes, colors and materials, each with its own SKU, barcode, price and weight.",
      },
      {
        title: "Reviews app included free",
        text: "Collect and moderate verified reviews without paying for a review app.",
      },
      {
        title: "CSV import & export",
        text: "Bring a catalog over from Shopify or WooCommerce in minutes, or export a clean spreadsheet any time.",
      },
      {
        title: "Compare-at pricing",
        text: "Show markdowns struck through on product pages, collections and the cart.",
      },
      {
        title: "Stock history",
        text: "Every stock change is recorded, so you can see how a count got where it is.",
      },
    ],
  },
  options: {
    eyebrow: "Protect every order",
    title: "Zero overselling on high-traffic product drops",
    text: "ShopsYard reserves stock at checkout and keeps your catalog and reviews in one place.",
    items: [
      {
        tag: "Opt /01 · Flash drops",
        title: "Checkout stock holds protect limited stock",
        text: "When a shopper starts checkout, ShopsYard holds their quantity for a set time, so buyers never double-claim the last unit.",
      },
      {
        tag: "Opt /02 · Bigger orders",
        title: "Add-ons and reviews on every product",
        text: "Offer paid upgrades like gift wrap at add-to-bag, and back every product page with real customer reviews.",
      },
    ],
  },
  faq: {
    eyebrow: "Sell online FAQ",
    title: "Questions about products & checkout",
    text: "Answers on variants, paid add-ons, profit margins, stock holds and reviews.",
    items: [
      {
        q: "Do I need a paid third-party app for product reviews?",
        a: "No. The ShopsYard Reviews app gives you star ratings, photo reviews, review-request emails and moderation, free on every plan.",
      },
      {
        q: "How does the checkout stock hold stop overselling?",
        a: "When a shopper starts checkout, the items in their cart are reserved for your chosen time (15 minutes by default) while they pay, so two shoppers never claim the last item.",
      },
      {
        q: "Can I track cost per item and profit margins?",
        a: "Yes. Add a cost per item next to the price and compare-at price, and the product page shows your profit and margin. Cost is never shown to shoppers.",
      },
      {
        q: "How do paid add-ons like gift wrap work?",
        a: "Create an add-on group under Products → Add-ons, with an included default and paid upgrades, then choose which products or collections offer it. The price is added on the product page and in the cart.",
      },
      {
        q: "Can I bulk import or export products via CSV?",
        a: "Yes. Import products, customers and stock from CSV, including Shopify and WooCommerce exports, and export products, customers, orders and inventory any time.",
      },
      {
        q: "Can shoppers ask to be told when something is back in stock?",
        a: "Yes. Sold-out sizes show a Notify me button. Requests are listed under Inventory, and the email goes out once when the item is restocked.",
      },
    ],
  },
  cta: {
    eyebrow: "Start selling fast",
    title: ["Your first store", "could sell today"],
    text: "Track profit margins, offer paid add-ons and reviews, and hold stock during checkout.",
    steps: [
      { title: "Add your products", href: "/sell-online" },
      { title: "Connect payments", href: "/payments" },
      { title: "Publish & share your store link" },
    ],
  },
};

export const PAYMENTS: FeaturePageData = {
  key: "payments",
  meta: {
    title: "Payments",
    description:
      "Accept cards, Apple Pay and Google Pay through Stripe, Safepay, JazzCash and Easypaisa, or bank transfer and cash on delivery, with no ShopsYard transaction fees.",
  },
  hero: {
    pill: "Payments · global cards & local wallets",
    title: ["Cards or wallets.", "COD too. ", "Zero markup."],
    lede: "Connect Stripe cards and Apple Pay, Safepay, JazzCash and Easypaisa, or accept cash on delivery, with 0% ShopsYard fees.",
    primary: { label: "Connect payments free", href: SIGNUP },
    secondary: { label: "Sell in other currencies", href: "/sell-internationally" },
    proof: [
      "0% ShopsYard transaction fee",
      "Automatic payment matching",
      "Stripe refunds from the order",
    ],
  },
  metrics: {
    eyebrow: "Built-in global & local checkout",
    title: "Accept cards, wallets, Raast & cash on delivery, with zero markup",
    items: [
      {
        value: "0%",
        title: "ShopsYard transaction fee",
        text: "Pay only your payment provider's standard rate, never an added platform surcharge.",
      },
      {
        value: "7",
        title: "Online & manual payment methods",
        text: "Stripe, Safepay, JazzCash and Easypaisa, plus bank transfer, wallet or Raast transfer, and cash on delivery.",
      },
      {
        value: "1-click",
        title: "Refunds from the admin",
        text: "Refund a Stripe order in full or in part straight from the order page.",
      },
    ],
  },
  grid: {
    eyebrow: "Welcome every way buyers pay",
    title: "Global cards and Pakistani wallets in one checkout",
    text: "Combine online gateways with cash on delivery and bank transfer, market by market, with no ShopsYard transaction fee.",
    items: [
      {
        icon: CreditCard,
        title: "Stripe cards, Apple & Google Pay",
        text: "Accept Visa, Mastercard and express mobile wallets from shoppers around the world.",
      },
      {
        icon: Wallet,
        title: "Safepay cards, wallets & Raast",
        text: "Offer Pakistani shoppers cards, wallets and instant Raast payments through one hosted checkout.",
      },
      {
        icon: Smartphone,
        title: "JazzCash & Easypaisa",
        text: "Connect merchant accounts for Pakistan's two largest mobile wallets in Settings → Payments.",
      },
      {
        icon: BadgePercent,
        title: "0% ShopsYard transaction fee",
        text: "Never pay a platform percentage on top of your provider, and keep 100% of manual payments.",
      },
      {
        icon: Banknote,
        title: "Cash on delivery & bank transfer",
        text: "Show your IBAN or wallet details at checkout. Unpaid orders wait under Awaiting payment until you mark them paid.",
      },
      {
        icon: RefreshCcw,
        title: "One-click Stripe refunds",
        text: "Refund in full or in part from the order page, and the order's balance updates itself.",
      },
    ],
  },
  deck: {
    eyebrow: "Automatic matching",
    title: "Every paid order moves cleanly from checkout to fulfillment",
    tabs: [
      {
        title: "Automatic payment verification",
        text: "Stripe, Safepay, JazzCash and Easypaisa payments are verified with the provider before an order is marked paid.",
      },
      {
        title: "Payment methods per market",
        text: "Offer cash on delivery and bank transfer in Pakistan while keeping Gulf and UK markets card-only.",
      },
      {
        title: "Refunds on the order",
        text: "Stripe refunds go back to the card automatically; for other methods the refund is recorded on the order.",
      },
    ],
    url: "shopsyard.com/admin/orders",
    label: "Order payments",
    builtInTitle: "Everything built into ShopsYard Payments",
    builtIn: [
      {
        title: "Zero ShopsYard transaction fee",
        text: "We never take a percentage of your sales, on any plan.",
      },
      {
        title: "Cash on delivery tracking",
        text: "Unpaid COD orders wait in Awaiting payment until you confirm the money arrived.",
      },
      {
        title: "Bank transfer instructions",
        text: "Your IBAN and account details are shown at checkout and on the order status page.",
      },
      {
        title: "Express Apple Pay & Google Pay",
        text: "Wallet buttons appear automatically for eligible shoppers on Stripe checkout.",
      },
      {
        title: "Test mode first",
        text: "Try each gateway in its sandbox, then switch to live when you're ready.",
      },
    ],
  },
  options: {
    eyebrow: "Choose your mix",
    title: "Built for international and cash-on-delivery commerce",
    text: "Combine online gateways with offline methods, market by market.",
    items: [
      {
        tag: "Opt /01 · Online gateways",
        title: "Stripe, Safepay, JazzCash & Easypaisa",
        text: "Hosted, secure checkout pages and automatic confirmation, so paid orders go straight to your shipping queue.",
      },
      {
        tag: "Opt /02 · Zero-fee manual",
        title: "Cash on delivery & bank transfer",
        text: "Keep 100% of manual payments with no card fees, tracked under Awaiting payment until confirmed.",
      },
    ],
  },
  faq: {
    eyebrow: "Payments FAQ",
    title: "Questions about payments & payouts",
    text: "Everything about Stripe, Pakistani gateways, cash on delivery and refunds.",
    items: [
      {
        q: "Does ShopsYard charge extra transaction fees on sales?",
        a: "No. ShopsYard takes 0% on every plan. You only pay your provider's standard fees for Stripe, Safepay, JazzCash or Easypaisa, and nothing on cash on delivery or bank transfer.",
      },
      {
        q: "How are cash on delivery and bank transfers handled?",
        a: "Orders paid by cash on delivery or bank transfer land under Awaiting payment, so your team can confirm the money arrived and mark them paid before or after fulfilling.",
      },
      {
        q: "Can customers pay with Apple Pay and Google Pay?",
        a: "Yes, through Stripe. Eligible shoppers see Apple Pay or Google Pay on the Stripe checkout page automatically.",
      },
      {
        q: "Do online gateways mark orders paid automatically?",
        a: "Yes. ShopsYard checks each payment with Stripe, Safepay, JazzCash or Easypaisa and marks the order paid as soon as the provider confirms it.",
      },
      {
        q: "Can I issue partial or full refunds in the admin?",
        a: "Yes. Stripe refunds go back to the card automatically. For the Pakistani gateways the refund is recorded in ShopsYard and you return the money from the provider's portal.",
      },
      {
        q: "Are Safepay, JazzCash and Easypaisa available everywhere?",
        a: "They're for stores selling in Pakistani rupees. Connect your merchant account and place one test order before going live. Stripe, bank transfer and cash on delivery work in any currency.",
      },
      {
        q: "Can customers pay by transfer and send a screenshot?",
        a: "Yes. Turn on bank transfer or JazzCash, Easypaisa and Raast transfer, and your details show at checkout. The customer uploads a screenshot on their order page, you get an email, check your account and click Mark as paid.",
      },
    ],
  },
  cta: {
    eyebrow: "Get paid every way",
    title: ["Cards & wallets", "ready today"],
    text: "Connect Stripe, Safepay, JazzCash and Easypaisa, or turn on bank transfer and cash on delivery with 0% fees.",
    steps: [
      { title: "Create your store" },
      { title: "Connect a gateway or COD", href: "/payments" },
      { title: "Take your first order" },
    ],
  },
};

export const SELL_INTERNATIONALLY: FeaturePageData = {
  key: "sell-internationally",
  meta: {
    title: "Sell internationally",
    description:
      "Sell in any currency from one store: markets with their own prices, .99 rounding, fixed prices per product, payment methods, shipping and taxes.",
  },
  hero: {
    pill: "Sell internationally · markets in any currency",
    title: ["Any currency ready.", "Sell local. ", "Scale global."],
    lede: "Set regional prices in any currency with smart .99 rounding, payment methods per market, and local shipping and tax rules.",
    primary: { label: "Expand globally free", href: SIGNUP },
    secondary: { label: "See payment methods", href: "/payments" },
    proof: ["Any ISO currency", "Smart .99 rounding", "Regional shipping & tax"],
  },
  metrics: {
    eyebrow: "Sell like a local brand",
    title: "One store that adapts currencies, prices & rules by region",
    items: [
      {
        value: "Any",
        title: "Currency for a market",
        text: "USD, AED, SAR, GBP, EUR, PKR, CAD, AUD and more, with your own rate or a live exchange rate.",
      },
      {
        value: "6",
        title: "Price rounding rules",
        text: "None, whole amount, .99, ending in 9, next 5 or next 10, so converted prices never look messy.",
      },
      {
        value: "$0",
        title: "Extra for multi-market apps",
        text: "Markets, shipping by region and tax rates are built into Settings, not sold as plugins.",
      },
    ],
  },
  grid: {
    eyebrow: "Regional storefront control",
    title: "Different currencies, prices & payment rules in every market",
    text: "Expand from one catalog into the Gulf, the UK, the US or anywhere else, with local rounding, shipping and taxes.",
    items: [
      {
        icon: Coins,
        title: "A currency for every market",
        text: "Sell in USD, AED, SAR, GBP, EUR, PKR, QAR, KWD, CAD, AUD or any other currency your shoppers use.",
      },
      {
        icon: Tag,
        title: "Smart .99 price rounding",
        text: "Turn converted prices into retail-ready ones (.99, ending in 9, next 5 or next 10) with zero odd decimals.",
      },
      {
        icon: SlidersHorizontal,
        title: "Live rates or fixed prices",
        text: "Adjust a market's prices by a percentage, or lock exact prices on your flagship products.",
      },
      {
        icon: CreditCard,
        title: "Payment methods per market",
        text: "Show Safepay and cash on delivery in Pakistan while Gulf and UK shoppers pay by card and wallet.",
      },
      {
        icon: Truck,
        title: "Shipping by country & city",
        text: "Set flat rates, free-shipping thresholds and order limits for every country, province or city you ship to.",
      },
      {
        icon: Globe,
        title: "Products per market",
        text: "Hide a product from a market where you can't sell it. Shoppers there won't see or buy it.",
      },
    ],
  },
  deck: {
    eyebrow: "Localized experience",
    title: "Every country gets its own currency, shipping & payment mix",
    tabs: [
      {
        title: "Automatic conversion & rounding",
        text: "Shoppers see familiar retail prices in their own currency, not awkward exchange-rate math.",
      },
      {
        title: "Regional shipping & tax rules",
        text: "Set free-shipping thresholds, regional rates and country or province tax rates in Checkout settings.",
      },
      {
        title: "Payment methods per region",
        text: "Offer Safepay and cash on delivery to Pakistani shoppers, and Stripe cards and Apple Pay in the UAE, Saudi Arabia and the UK.",
      },
    ],
    url: "shopsyard.com/admin/settings/markets",
    label: "Markets",
    builtInTitle: "Everything included for cross-border commerce",
    builtIn: [
      {
        title: "Any store currency",
        text: "USD, AED, SAR, GBP, EUR, PKR, QAR, KWD, OMR, BHD, CAD, AUD and more.",
      },
      {
        title: "Live rates + % adjustment",
        text: "Move a market's prices up or down by a percentage to cover duties or shipping.",
      },
      {
        title: "6 rounding rules",
        text: "None, whole amount, .99, ending in 9, next 5 or next 10, so every market looks curated.",
      },
      {
        title: "Fixed prices per product",
        text: "Lock an exact price for a flagship product in a specific market any time.",
      },
      {
        title: "Shopper's choice of country",
        text: "Shoppers are placed in a market by location, and can switch country in the store footer.",
      },
    ],
  },
  options: {
    eyebrow: "Expand region by region",
    title: "Tailor pricing, shipping & gateways for every audience",
    text: "Run your home market and your international expansion from one ShopsYard catalog.",
    items: [
      {
        tag: "Opt /01 · Gulf & international",
        title: "Cards, express wallets & AED/GBP",
        text: "Reach shoppers in the UAE, Saudi Arabia, the UK and the US with converted .99 prices and Stripe Apple Pay and Google Pay.",
      },
      {
        tag: "Opt /02 · Domestic PKR",
        title: "Local wallets, Raast & cash on delivery",
        text: "Serve home shoppers with PKR pricing, Safepay, JazzCash and Easypaisa, and trusted cash on delivery.",
      },
    ],
  },
  faq: {
    eyebrow: "Markets FAQ",
    title: "Questions about selling globally",
    text: "Answers on currencies, exchange rates, price rounding and regional rules.",
    items: [
      {
        q: "How do currency conversion and rounding work?",
        a: "Create a market (like Gulf in AED or UK in GBP), enter your own rate or use a live exchange rate, add a % adjustment if you need one, and choose a rounding rule (.99, ending in 9, next 5 or next 10).",
      },
      {
        q: "Can I set my own prices for specific products?",
        a: "Yes. Prices convert automatically, and you can lock a fixed price for any product in any market.",
      },
      {
        q: "Which currencies are supported?",
        a: "Any currency with a standard three-letter code. Each market has one currency and a list of countries, and every store keeps a primary market in its own currency.",
      },
      {
        q: "Can I offer Safepay and COD only to Pakistani shoppers?",
        a: "Yes. Payment methods are chosen per market. Safepay, JazzCash, Easypaisa and Raast transfer are PKR-only, so they're never offered elsewhere.",
      },
      {
        q: "How do shipping thresholds and taxes work across markets?",
        a: "Shipping fees and free-shipping thresholds are set once and converted at the market's rate. Tax rates are set by country or province, and the most specific rate wins.",
      },
      {
        q: "How do shoppers end up in the right market?",
        a: "The store picks a market from the shopper's location, and they can change country in the store footer. Their cart is re-priced in the new currency.",
      },
    ],
  },
  cta: {
    eyebrow: "Sell across borders",
    title: ["Global markets", "could be live today"],
    text: "Sell in any currency with smart .99 rounding and per-market payment and tax rules.",
    steps: [
      { title: "Create your store" },
      { title: "Add a market & currency", href: "/sell-internationally" },
      { title: "Share your store worldwide" },
    ],
  },
};

export const MARKETING: FeaturePageData = {
  key: "marketing",
  meta: {
    title: "Marketing",
    description:
      "Launch discount codes, automatic discounts, scheduled sales and SEO blog posts from your ShopsYard admin, with no marketing plugins.",
  },
  hero: {
    pill: "Marketing · discounts, sales & blog",
    title: ["Launch promos.", "Rank in search. ", "Grow orders."],
    lede: "Create discount codes, automatic cart offers, scheduled sales and SEO blog posts, with no marketing plugins needed.",
    primary: { label: "Launch your first promo", href: SIGNUP },
    secondary: { label: "See plans", href: "/pricing" },
    proof: ["4 discount types", "Scheduled sales", "Built-in blog"],
  },
  metrics: {
    eyebrow: "Built-in promotions & organic growth",
    title: "Run codes, sales & SEO content without paid marketing plugins",
    items: [
      {
        value: "4",
        title: "Discount types",
        text: "Amount off order, amount off products, buy X get Y, and free shipping, as codes or automatic discounts.",
      },
      {
        value: "Auto",
        title: "Scheduled sale prices",
        text: "Schedule sales with start and end dates. Prices change and go back on their own.",
      },
      {
        value: "$0",
        title: "For a blog & content pages",
        text: "Publish lookbooks, style guides and stories with their own search titles and descriptions.",
      },
    ],
  },
  grid: {
    eyebrow: "Campaigns built to convert",
    title: "Launch codes, scheduled sales & SEO content with zero apps",
    text: "Create urgency with sales and cart incentives while your blog grows search traffic over time.",
    items: [
      {
        icon: Ticket,
        title: "4 discount types",
        text: "Amount off order, amount off products, buy X get Y and free shipping, as codes or automatic discounts.",
      },
      {
        icon: CalendarClock,
        title: "Scheduled sales",
        text: "Plan weekend or festive sales with exact start and end dates, and prices that go back automatically.",
      },
      {
        icon: Tag,
        title: "Clean sale prices",
        text: "Round sale prices down to a whole amount, ending in 9, or a multiple of 10 or 100, so price tags stay sharp.",
      },
      {
        icon: Shield,
        title: "Usage & combination rules",
        text: "Limit a code to one use per customer, set a minimum spend, and choose exactly which discounts combine.",
      },
      {
        icon: FileText,
        title: "Blog & content pages",
        text: "Publish stories with rich text, featured images, custom URLs, search descriptions and scheduled dates.",
      },
      {
        icon: Star,
        title: "Reviews with a thank-you",
        text: "Send a one-time discount code after a photo review, and show your best reviews in every campaign.",
      },
    ],
  },
  deck: {
    eyebrow: "Acquisition & retention",
    title: "Drive organic traffic and grow average order value",
    tabs: [
      {
        title: "Blog & lookbooks",
        text: "Write stories with rich formatting, featured images, custom URLs, scheduled publish dates and search descriptions.",
      },
      {
        title: "Combination rules",
        text: "Avoid stacking surprises: choose exactly when product discounts combine with order or shipping discounts.",
      },
      {
        title: "Discounts by market",
        text: "Run a code in every market or only some. Fixed amounts and minimums convert to each market's currency.",
      },
    ],
    url: "shopsyard.com/admin/discounts/sales",
    label: "Sales",
    builtInTitle: "Everything built into ShopsYard Marketing",
    builtIn: [
      {
        title: "Discount code generator",
        text: "Generate a random code or type a branded one like EID20.",
      },
      {
        title: "Automatic discounts",
        text: "Free shipping over a threshold or % off, applied on their own with no code to type.",
      },
      {
        title: "Usage limits",
        text: "Cap a code's total uses or limit it to once per customer.",
      },
      {
        title: "Search-friendly URLs & meta tags",
        text: "Control titles, descriptions and handles for every post, collection and product.",
      },
      {
        title: "Zero third-party discount apps",
        text: "No monthly apps for buy X get Y, scheduled sales or lookbooks.",
      },
    ],
  },
  options: {
    eyebrow: "Attract & retain",
    title: "Pair sales with evergreen SEO storytelling",
    text: "Combine an immediate promo lift with search visibility that builds over time, in one admin.",
    items: [
      {
        tag: "Opt /01 · Urgency campaigns",
        title: "Scheduled sales & cart incentives",
        text: "Schedule seasonal markdowns ahead of time and pair them with buy X get Y or free shipping over a minimum spend.",
      },
      {
        tag: "Opt /02 · Organic discovery",
        title: "Lookbooks & search snippets",
        text: "Publish blog stories that link to your collections, so buyers discover your brand straight from search.",
      },
    ],
  },
  faq: {
    eyebrow: "Marketing FAQ",
    title: "Questions about promos & SEO",
    text: "How discount codes, automatic discounts, scheduled sales and blog posts work.",
    items: [
      {
        q: "What discount types are built into ShopsYard?",
        a: "Amount off order, amount off products, buy X get Y, and free shipping. Each works as a code customers type or as an automatic discount.",
      },
      {
        q: "How do scheduled sales change prices?",
        a: "Pick a discount, the products and the dates. ShopsYard writes the sale price onto each product with the old price struck through, rounds it down if you like, and puts the exact old price back when the sale ends.",
      },
      {
        q: "Can I stop codes stacking together?",
        a: "Yes. A discount only combines with others if you allow it, and at most one product, one order and one shipping discount apply together. Otherwise checkout uses the single best discount.",
      },
      {
        q: "Does ShopsYard include a blog for SEO?",
        a: "Yes. Online store → Blog posts gives you blogs with rich text, featured images, custom URLs, scheduled publishing and search fields.",
      },
      {
        q: "Can I limit a code to one use per customer?",
        a: "Yes. Limit a discount to once per customer (checked by email), set a total number of uses, or both.",
      },
      {
        q: "Do I need paid apps for sale pricing?",
        a: "No. Sales, discounts, buy X get Y and the blog are all part of ShopsYard.",
      },
    ],
  },
  cta: {
    eyebrow: "Grow repeat orders",
    title: ["Sales & SEO", "could run today"],
    text: "Run discount codes, automatic discounts, scheduled sales and lookbooks with zero apps.",
    steps: [
      { title: "Create your store" },
      { title: "Create a discount or sale", href: "/marketing" },
      { title: "Publish your first blog post" },
    ],
  },
};

export const RUN_YOUR_BUSINESS: FeaturePageData = {
  key: "run-your-business",
  meta: {
    title: "Run your business",
    description:
      "Orders, customers, staff and domains in one admin: To ship and Awaiting payment views, 4 staff roles, two-step sign-in, CSV export and custom domains with SSL.",
  },
  hero: {
    pill: "Run your business · orders, staff & domains",
    title: ["Every order.", "Every role. ", "One place."],
    lede: "Work through paid and cash-on-delivery orders, keep customer histories, give staff 4 scoped roles, and connect your own domain with SSL.",
    primary: { label: "Start managing free", href: SIGNUP },
    secondary: { label: "See plans", href: "/pricing" },
    proof: ["Custom order IDs", "4 staff roles", "Automatic SSL"],
  },
  metrics: {
    eyebrow: "Built for daily operations",
    title: "Orders, customers, staff & domains, all organized",
    items: [
      {
        value: "4",
        title: "Order views",
        text: "All, To ship, Awaiting payment and Paid, so you never hunt through a crowded table.",
      },
      {
        value: "4",
        title: "Staff roles",
        text: "Invite people as Store Administrator, Catalog Manager, Order Manager or Content Designer.",
      },
      {
        value: "SSL",
        title: "Automatic for your domain",
        text: "Connect yourbrand.com with guided DNS steps; HTTPS certificates are issued and renewed for you.",
      },
    ],
  },
  grid: {
    id: "analytics",
    eyebrow: "Streamline back-office work",
    title: "Move every order from checkout to delivery, safely with your team",
    text: "Ship paid orders fast, keep cash-on-delivery confirmations separate, lock down staff access and own your domain.",
    items: [
      {
        icon: PackageCheck,
        title: "Focused order views",
        text: "Filter All, To ship, Awaiting payment and Paid orders without digging through noisy tables.",
      },
      {
        icon: Hash,
        title: "Custom order IDs",
        text: "Give order numbers your own prefix and suffix (e.g. #SY-1042) in Settings → General.",
      },
      {
        icon: Users,
        title: "Customer profiles",
        text: "See each customer's orders, total spent and saved addresses, and export them all to CSV.",
      },
      {
        icon: KeyRound,
        title: "4 scoped staff roles",
        text: "Invite people as Store Administrator, Catalog Manager, Order Manager or Content Designer with 7-day links.",
      },
      {
        icon: ShieldCheck,
        title: "Two-step sign-in",
        text: "Protect payouts, customer records and orders with an authenticator app and recovery codes.",
      },
      {
        icon: FileDown,
        title: "CSV export any time",
        text: "Download products, customers, orders and inventory whenever you want. Your data stays yours.",
      },
    ],
  },
  deck: {
    eyebrow: "Team security & infrastructure",
    title: "Delegate daily operations without sharing your owner login",
    tabs: [
      {
        title: "4 role-based staff permissions",
        text: "Invite teammates with 7-day links and keep Order Managers and Content Designers to the parts they need.",
      },
      {
        title: "Two-step sign-in",
        text: "Protect your store, payouts and customer records with two-factor sign-in on staff accounts.",
      },
      {
        title: "Custom domains with automatic SSL",
        text: "Serve shoppers on yourbrand.com while ShopsYard handles certificates and hosting.",
      },
    ],
    url: "shopsyard.com/admin/orders",
    label: "Orders",
    builtInTitle: "Everything built into ShopsYard operations",
    builtIn: [
      {
        title: "Awaiting payment vs Paid",
        text: "Keep unpaid cash-on-delivery and bank-transfer orders apart until the money is confirmed.",
      },
      {
        title: "7-day team invites",
        text: "Bring on contractors or packing staff with links that expire.",
      },
      {
        title: "Customer email notifications",
        text: "Order confirmation, shipped, canceled and refunded emails go out on their own.",
      },
      {
        title: "Custom order ID format",
        text: "Number orders with your own prefix and suffix, e.g. #SY-1001.",
      },
      {
        title: "Managed hosting",
        text: "On Cloud, hosting, security, backups and updates are handled for you.",
      },
    ],
  },
  options: {
    eyebrow: "Scale your workflow",
    title: "Built for solo operators today and full teams tomorrow",
    text: "Start on your own, then hand off fulfillment, catalog updates and theme edits as orders grow.",
    items: [
      {
        tag: "Opt /01 · Fulfillment speed",
        title: "Zero guesswork on daily dispatch",
        text: "Start each morning in the To ship view, confirm cash-on-delivery orders separately, and let shipping emails go out automatically.",
      },
      {
        tag: "Opt /02 · Team governance",
        title: "Scoped roles + two-step sign-in",
        text: "Hand theme work to Content Designers and packing to Order Managers without exposing settings or payment keys.",
      },
    ],
  },
  faq: {
    eyebrow: "Operations FAQ",
    title: "Questions about managing your store",
    text: "Answers on order views, customers, staff roles, two-step sign-in and custom domains.",
    items: [
      {
        q: "What roles can I give team members?",
        a: "Invite people by email with a 7-day link as Store Administrator, Catalog Manager, Order Manager or Content Designer, so everyone sees only the tools they need. You can only give roles with access you have yourself.",
      },
      {
        q: "How do custom domains and SSL certificates work?",
        a: "Add yourbrand.com under Settings → Domains and follow the DNS steps. ShopsYard issues and renews the HTTPS certificate for you.",
      },
      {
        q: "How do To ship and Awaiting payment differ?",
        a: "To ship lists orders ready to send. Awaiting payment holds cash-on-delivery and bank-transfer orders until you mark them paid.",
      },
      {
        q: "Can I customize order numbers?",
        a: "Yes. Set a prefix and suffix in Settings → General, e.g. #SY-1001. Numbers count up per store.",
      },
      {
        q: "Is two-step sign-in supported?",
        a: "Yes. Anyone can turn on two-step sign-in with an authenticator app, with recovery codes in case they lose their phone.",
      },
      {
        q: "Can I export customers and orders to CSV?",
        a: "Yes. Export products, customers, orders and inventory from their list pages at any time.",
      },
    ],
  },
  cta: {
    eyebrow: "Operate with clarity",
    title: ["Orders & staff", "ready today"],
    text: "Work through paid and COD orders, invite staff with 4 roles, and connect your own domain.",
    steps: [
      { title: "Create your store" },
      { title: "Invite your team", href: "/run-your-business" },
      { title: "Connect your domain" },
    ],
  },
};
