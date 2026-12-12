import Image from "next/image";
import { ArrowLeft, Check, ChevronDown, Download, GripVertical, Plus } from "lucide-react";
import { Chip, Row } from "@/components/site/ui";
import { AdminShell, MockButton, MockCard, SETTINGS_NAV } from "./admin-shell";

/*
 * Hero pictures for the feature pages, drawn in code like the Figma frames
 * (they stay sharp and can't go stale like screenshots). The store, products,
 * orders and names in them are made up.
 */

function Field({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[11px] text-fg-muted">{label}</span>
      <span className="truncate rounded-lg border border-line bg-paper-2 px-3 py-2 text-[13px] font-medium">
        {value}
      </span>
    </span>
  );
}

function Kv({ k, v, strong = true }: { k: string; v: React.ReactNode; strong?: boolean }) {
  return (
    <Row>
      <span className="text-xs text-fg-muted">{k}</span>
      <span className={`text-right text-xs ${strong ? "font-semibold" : ""}`}>{v}</span>
    </Row>
  );
}

/* ---------- Store builder: the theme editor ---------- */

const EDITOR_GROUPS: { name: string; items: string[] }[] = [
  { name: "Header", items: ["Announcement bar", "Header"] },
  {
    name: "Home page",
    items: ["Image banner", "Featured collection", "Category list", "New arrivals", "Testimonials"],
  },
  { name: "Footer", items: ["Footer"] },
];

export function ThemeEditorMock() {
  return (
    <figure className="overflow-hidden rounded-[18px] border border-white/10 bg-paper text-left text-fg shadow-[0_40px_100px_-40px_rgb(0_0_0/0.7)]">
      <figcaption className="sr-only">
        The ShopsYard theme editor: a list of sections on the left, a live preview of the
        store&apos;s image banner in the middle, and the banner&apos;s settings on the right.
      </figcaption>
      <div aria-hidden>
        <div className="flex h-12 items-center justify-between gap-3 border-b border-line px-4 text-xs">
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1 text-fg-muted">
              <ArrowLeft className="size-3.5" /> Exit
            </span>
            <span className="font-semibold">Foundry</span>
            <Chip className="!py-0.5">Live</Chip>
            <span className="hidden items-center gap-6 rounded-md border border-line bg-paper-2 px-2.5 py-1 sm:flex">
              Home page <ChevronDown className="size-3" />
            </span>
          </span>
          <span className="flex items-center gap-3">
            <span className="hidden text-fg-muted md:inline">Desktop | Phone</span>
            <span className="hidden text-fg-muted md:inline">All changes saved</span>
            <MockButton>Publish</MockButton>
          </span>
        </div>
        <div className="flex lg:h-[612px]">
          <div className="hidden w-[256px] shrink-0 flex-col border-r border-line text-[13px] lg:flex">
            <div className="flex gap-5 border-b border-line px-4 py-3 text-xs">
              <span className="font-semibold text-ember">Sections</span>
              <span className="text-fg-muted">Theme settings</span>
            </div>
            <div className="flex flex-col gap-1 p-3">
              {EDITOR_GROUPS.map((g) => (
                <div key={g.name} className="flex flex-col gap-0.5">
                  <span className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.06em] text-fg-muted">
                    {g.name}
                  </span>
                  {g.items.map((item) => (
                    <span
                      key={item}
                      className={`flex items-center justify-between rounded-md px-3 py-[7px] ${
                        item === "Image banner" ? "bg-ember-soft font-medium text-ember" : ""
                      }`}
                    >
                      {item}
                      <GripVertical className="size-3.5 text-fg-muted/60" />
                    </span>
                  ))}
                  <span className="flex items-center gap-1 px-3 py-1 text-xs font-medium text-ember">
                    <Plus className="size-3" /> Add section
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="min-w-0 flex-1 bg-paper-2 p-3 sm:p-4">
            <div className="flex h-full flex-col overflow-hidden rounded-lg border border-line bg-paper">
              <div className="bg-ink py-1.5 text-center text-[10px] font-semibold tracking-[0.08em] text-white">
                FREE SHIPPING ON ORDERS OVER $75
              </div>
              <div className="flex items-center justify-between px-4 py-3 text-[10px] tracking-[0.06em] text-fg-muted">
                <span className="hidden sm:inline">SHOP ALL · COLLECTIONS</span>
                <span className="font-serif text-base font-semibold tracking-[0.12em] text-fg">
                  NOOR STUDIO
                </span>
                <span>SEARCH · BAG (0)</span>
              </div>
              <div className="relative min-h-[300px] flex-1 outline outline-2 -outline-offset-2 outline-ember">
                <Image
                  src="/site/photos/crafted-heritage.webp"
                  alt=""
                  fill
                  sizes="(min-width: 1024px) 700px, 100vw"
                  className="object-cover object-[center_30%]"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-black/55 via-black/15 to-transparent" />
                <div className="absolute bottom-8 left-6 flex flex-col items-start gap-3 text-white sm:left-8">
                  <span className="text-[10px] font-semibold tracking-[0.1em] text-[#fb9a6c]">
                    SELECTED SECTION · IMAGE BANNER
                  </span>
                  <span className="font-serif text-3xl leading-[1.05] sm:text-4xl">
                    Crafted
                    <br />
                    Heritage
                  </span>
                  <span className="bg-white px-4 py-2 text-[10px] font-semibold tracking-[0.08em] text-fg">
                    SHOP COLLECTION
                  </span>
                </div>
              </div>
            </div>
          </div>
          <div className="hidden w-[256px] shrink-0 flex-col gap-4 border-l border-line p-4 xl:flex">
            <span className="text-sm font-semibold">Image banner</span>
            <Field label="Heading" value="Crafted Heritage" />
            <Field label="Button label" value="SHOP COLLECTION" />
            <Field label="Dynamic value" value="{{ collection.title }}" />
            <span className="flex flex-col gap-1.5">
              <span className="text-[11px] text-fg-muted">Color scheme</span>
              <span className="flex gap-1.5 text-xs font-medium">
                <span className="rounded-md bg-paper-2 px-3 py-1.5">Light</span>
                <span className="rounded-md bg-paper-2 px-3 py-1.5">Soft</span>
                <span className="rounded-md bg-ember px-3 py-1.5 text-white">Brand</span>
              </span>
            </span>
          </div>
        </div>
      </div>
    </figure>
  );
}

/* ---------- Sell online: product page ---------- */

export function ProductMock() {
  return (
    <AdminShell
      nav={[
        "Home",
        "Orders",
        "Products",
        "Collections",
        "Add-ons",
        "Categories",
        "Inventory",
        "Customers",
        "Discounts",
        "Markets",
        "Online store",
        "Settings",
      ]}
      active="Products"
      crumbs={["Home", "Products", "Midnight Velvet Abaya"]}
      title="Midnight Velvet Abaya"
      action={<MockButton>Save product</MockButton>}
      caption="A product in the ShopsYard admin: price, compare-at price and cost with the computed profit and margin, stock and add-ons, and a search engine preview."
    >
      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <div className="flex flex-col gap-4">
          <MockCard title="Pricing & margin">
            <div className="grid grid-cols-3 gap-3">
              <Field label="Price" value="$129.00" />
              <Field label="Compare-at price" value="$159.00" />
              <Field label="Cost per item" value="$48.00" />
            </div>
            <Row className="bg-emerald-soft">
              <span className="text-xs font-semibold text-emerald">Profit: $81.00</span>
              <span className="text-xs font-semibold text-emerald">Margin: 62.8%</span>
            </Row>
          </MockCard>
          <MockCard title="Search engine listing">
            <span className="flex flex-col gap-1">
              <span className="truncate text-xs text-emerald">
                https://noorstudio.com/products/midnight-velvet-abaya
              </span>
              <span className="text-[15px] font-semibold">
                Midnight Velvet Abaya — Hand-Finished Winter Collection
              </span>
              <span className="text-xs text-fg-muted">
                Soft breathable velvet with subtle cuff embroidery. ★★★★★ 4.9 (142 reviews)
              </span>
            </span>
          </MockCard>
        </div>
        <MockCard title="Inventory & variants" aside={<Chip>Active</Chip>} className="self-start">
          <div className="flex flex-col gap-2">
            <Kv k="SKU" v="MVA-001" />
            <Kv k="Available" v="42 units" />
            <Kv k="Low stock at" v="5 units" />
            <Kv k="Checkout stock hold" v="15 minutes" />
            <Kv k="Add-ons" v="Gift wrap (+$8)" />
          </div>
        </MockCard>
      </div>
    </AdminShell>
  );
}

/* ---------- Payments: Settings → Payments ---------- */

const GATEWAYS = [
  {
    name: "Stripe",
    status: <Chip>Connected</Chip>,
    text: "Cards, Apple Pay & Google Pay · Refunds go back automatically.",
    action: "Configure",
  },
  {
    name: "Safepay",
    status: <Chip tone="ember">Beta · PKR</Chip>,
    text: "Pakistan: cards, wallets and Raast through one hosted checkout.",
    action: "Connect",
  },
  {
    name: "JazzCash",
    status: <Chip tone="ember">Beta · PKR</Chip>,
    text: "Pakistan: JazzCash merchant account.",
    action: "Connect",
  },
  {
    name: "Easypaisa",
    status: <Chip tone="ember">Beta · PKR</Chip>,
    text: "Pakistan: Easypay merchant account (hosted checkout).",
    action: "Connect",
  },
];

export function PaymentsMock() {
  return (
    <AdminShell
      nav={SETTINGS_NAV}
      back
      active="Payments"
      crumbs={["Home", "Settings", "Payments"]}
      title="Payments"
      caption="Settings, Payments in the ShopsYard admin: Stripe connected, Safepay, JazzCash and Easypaisa ready to connect, and bank transfer, wallet transfer and cash on delivery turned on."
    >
      <p className="-mt-2 text-xs text-fg-muted">
        Online gateways that confirm payments automatically, and manual methods you confirm
        yourself.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        {GATEWAYS.map((g) => (
          <MockCard key={g.name} title={g.name} aside={g.status}>
            <span className="text-xs leading-5 text-fg-muted">{g.text}</span>
            <span className="self-start">
              <MockButton tone={g.action === "Connect" ? "ember" : "outline"}>
                {g.action}
              </MockButton>
            </span>
          </MockCard>
        ))}
      </div>
      <MockCard title="Manual payment methods (no gateway fees)">
        <div className="flex flex-wrap gap-2">
          {["Bank transfer", "JazzCash / Easypaisa / Raast transfer", "Cash on delivery"].map(
            (m) => (
              <span
                key={m}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-soft px-3 py-1.5 text-xs font-medium text-emerald"
              >
                {m} <Check className="size-3.5" />
              </span>
            ),
          )}
        </div>
      </MockCard>
    </AdminShell>
  );
}

/* ---------- Sell internationally: Settings → Markets ---------- */

const MARKETS = [
  { name: "Primary market", sub: "All other countries", cur: "USD", tag: "Primary" },
  { name: "Gulf", sub: "AE, SA, QA, KW, OM, BH", cur: "AED", tag: "Active", on: true },
  { name: "United Kingdom", sub: "GB", cur: "GBP", tag: "Active" },
  { name: "Pakistan", sub: "PK · Safepay & COD", cur: "PKR", tag: "Active" },
];

export function MarketsMock() {
  return (
    <AdminShell
      nav={SETTINGS_NAV}
      back
      active="Markets"
      crumbs={["Home", "Settings", "Markets"]}
      title="Markets"
      action={<MockButton>Add market</MockButton>}
      caption="Settings, Markets in the ShopsYard admin: a primary market in USD and markets for the Gulf, the UK and Pakistan, with the Gulf market's currency, rounding and payment methods open."
    >
      <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
        <div className="flex flex-col gap-2.5">
          {MARKETS.map((m) => (
            <div
              key={m.name}
              className={`flex items-center justify-between gap-3 rounded-xl border bg-paper px-4 py-3.5 ${
                m.on ? "border-ember ring-2 ring-ember/15" : "border-line"
              }`}
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-semibold">{m.name}</span>
                <span className="truncate text-xs text-fg-muted">{m.sub}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="text-xs font-semibold">{m.cur}</span>
                <Chip tone={m.tag === "Primary" ? "neutral" : "emerald"}>{m.tag}</Chip>
              </span>
            </div>
          ))}
        </div>
        <MockCard title="Edit market · Gulf (AED)" className="self-start">
          <div className="flex flex-col gap-2">
            <Kv k="Currency" v="AED · UAE dirham" />
            <Kv k="Countries" v="AE, SA, QA, KW, OM, BH" />
            <Kv k="Exchange rate" v="Live rate" />
            <Kv k="Price adjustment" v="+0%" />
            <Kv k="Rounding" v="Up to .99 (AED 244.99)" />
            <Kv k="Payment methods" v="Stripe · Bank transfer · COD" />
          </div>
        </MockCard>
      </div>
    </AdminShell>
  );
}

/* ---------- Marketing: Discounts → Create discount ---------- */

const DISCOUNT_ROWS: [string, string][] = [
  ["Method", "Discount code · EID20 (generated)"],
  ["Value", "20% off · Applies to: The Velvet Edit"],
  ["Minimum purchase", "Minimum purchase amount: $75.00"],
  ["Usage limits", "Limit to one use per customer · Combines with free shipping"],
  ["Active dates", "Starts Dec 10, 2026 → Ends Dec 15, 2026"],
];

export function DiscountMock() {
  return (
    <AdminShell
      nav={[
        "Home",
        "Orders",
        "Products",
        "Customers",
        "Discounts",
        "Sales",
        "Markets",
        "Online store",
        "Blog posts",
        "Settings",
      ]}
      active="Discounts"
      crumbs={["Home", "Discounts", "Create discount"]}
      title="Create discount"
      action={<MockButton>Create discount</MockButton>}
      caption="Creating a discount in the ShopsYard admin: a 20% code, EID20, for one collection with a $75 minimum, one use per customer and dates in December."
    >
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="flex flex-col gap-4">
          <MockCard title="Discount type">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {["Amount off order", "Amount off products", "Buy X get Y", "Free shipping"].map(
                (t) => (
                  <span
                    key={t}
                    className={`rounded-lg border px-3 py-2.5 text-xs font-medium ${
                      t === "Amount off products"
                        ? "border-ember bg-ember-soft text-ember"
                        : "border-line"
                    }`}
                  >
                    {t}
                  </span>
                ),
              )}
            </div>
          </MockCard>
          <MockCard title="Details">
            <div className="flex flex-col gap-2">
              {DISCOUNT_ROWS.map(([k, v]) => (
                <Kv key={k} k={k} v={v} strong={false} />
              ))}
            </div>
          </MockCard>
        </div>
        <MockCard title="Summary" aside={<Chip>Active</Chip>} className="self-start">
          <span className="font-display text-2xl font-semibold">EID20</span>
          <ul className="flex list-disc flex-col gap-1.5 pl-4 text-xs text-fg-muted">
            <li>20% off collection: The Velvet Edit</li>
            <li>Minimum purchase of $75.00</li>
            <li>One use per customer</li>
            <li>Active Dec 10 – Dec 15</li>
          </ul>
        </MockCard>
      </div>
    </AdminShell>
  );
}

/** Marketing deck: a scheduled sale. */
export function SaleMock() {
  return (
    <div aria-hidden className="flex flex-col gap-4 bg-paper-2 p-5 text-left text-fg sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <span className="font-display text-lg font-semibold">Sales</span>
        <MockButton>Run a sale</MockButton>
      </div>
      {[
        { n: "Eid Sale", d: "20% off · 3 collections", when: "Dec 10 – Dec 15", s: "Scheduled" },
        { n: "Winter clearance", d: "$10 off · 48 products", when: "Until Dec 31", s: "Running" },
        { n: "11.11", d: "15% off · All products", when: "Nov 11", s: "Ended" },
      ].map((r) => (
        <div
          key={r.n}
          className="flex items-center justify-between gap-3 rounded-xl border border-line bg-paper px-4 py-3.5"
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-semibold">{r.n}</span>
            <span className="truncate text-xs text-fg-muted">
              {r.d} · {r.when}
            </span>
          </span>
          <Chip tone={r.s === "Running" ? "emerald" : r.s === "Scheduled" ? "ember" : "neutral"}>
            {r.s}
          </Chip>
        </div>
      ))}
      <MockCard title="Eid Sale · rounding">
        <div className="flex flex-col gap-2">
          <Kv k="$50.00 with 20% off" v="$39.00 (rounded down, ending in 9)" />
          <Kv k="Ends" v="Prices go back automatically" />
        </div>
      </MockCard>
    </div>
  );
}

/* ---------- Run your business: Orders ---------- */

const ORDERS = [
  {
    id: "#1042",
    who: "Mariam Al-Mansoor · London",
    pay: <Chip>Paid</Chip>,
    ful: <Chip tone="neutral">Shipped</Chip>,
    total: "$129.00",
  },
  {
    id: "#1041",
    who: "Tariq K. · Dubai",
    pay: <Chip>Paid</Chip>,
    ful: <Chip tone="ember">To ship</Chip>,
    total: "$249.00",
  },
  {
    id: "#1040",
    who: "Sara N. · Karachi",
    pay: <Chip tone="ember">Awaiting payment (COD)</Chip>,
    ful: <Chip tone="neutral">Unfulfilled</Chip>,
    total: "$84.00",
  },
];

export function OrdersMock() {
  return (
    <AdminShell
      nav={[
        "Home",
        "Orders",
        "Products",
        "Customers",
        "Discounts",
        "Markets",
        "Online store",
        "General",
        "Domains",
        "Team",
      ]}
      active="Orders"
      crumbs={["Home", "Orders"]}
      title="Orders"
      action={
        <MockButton tone="outline">
          <Download className="size-3.5" /> Export CSV
        </MockButton>
      }
      caption="Orders in the ShopsYard admin, with All, To ship, Awaiting payment and Paid views, plus team roles and a connected custom domain."
    >
      <div className="flex flex-col overflow-hidden rounded-xl border border-line bg-paper">
        <div className="flex gap-1 overflow-hidden border-b border-line px-3 pt-2 text-xs">
          {["All (24)", "To ship (4)", "Awaiting payment (2)", "Paid (18)"].map((t, i) => (
            <span
              key={t}
              className={`whitespace-nowrap px-3 py-2 ${i === 0 ? "border-b-2 border-ember font-semibold" : "text-fg-muted"}`}
            >
              {t}
            </span>
          ))}
        </div>
        {ORDERS.map((o) => (
          <div
            key={o.id}
            className="grid grid-cols-[1fr_auto] items-center gap-3 border-b border-line px-4 py-3.5 last:border-0 md:grid-cols-[64px_1fr_190px_110px_80px]"
          >
            <span className="text-sm font-semibold">{o.id}</span>
            <span className="hidden truncate text-sm md:block">{o.who}</span>
            <span className="hidden md:block">{o.pay}</span>
            <span className="hidden md:block">{o.ful}</span>
            <span className="text-right text-sm font-semibold">{o.total}</span>
          </div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <MockCard title="Team roles">
          <span className="flex flex-wrap gap-1.5">
            {["Store Administrator", "Catalog Manager", "Order Manager", "Content Designer"].map(
              (r) => (
                <Chip key={r} tone="neutral">
                  {r}
                </Chip>
              ),
            )}
          </span>
        </MockCard>
        <MockCard title="Domains">
          <Row>
            <span className="text-xs font-semibold">yourbrand.com</span>
            <span className="flex gap-1.5">
              <Chip>Connected</Chip>
              <Chip tone="neutral">SSL active</Chip>
            </span>
          </Row>
        </MockCard>
      </div>
    </AdminShell>
  );
}

/** A screenshot filling a browser frame in the sandstone deck. */
export function DeckShot({
  src,
  width,
  height,
  alt,
  position = "object-top",
}: {
  src: string;
  width: number;
  height: number;
  alt: string;
  position?: string;
}) {
  return (
    <Image
      src={src}
      alt={alt}
      width={width}
      height={height}
      sizes="(min-width: 1024px) 660px, 100vw"
      className={`aspect-[661/370] w-full object-cover ${position}`}
    />
  );
}
