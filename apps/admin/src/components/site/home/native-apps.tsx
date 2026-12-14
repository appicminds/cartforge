import { FileSpreadsheet, Gift, Star } from "lucide-react";
import { Chip, Eyebrow, IconBadge, Opt } from "../ui";

/** "Section — Zero third-party app tax": reviews, add-ons and CSV tools that come with ShopsYard. */
export function NativeApps() {
  return (
    <section aria-labelledby="native-title" className="band-rise bg-paper-2 text-fg">
      <div className="container-x flex flex-col gap-14 py-20 sm:py-28">
        <div className="flex flex-col items-center gap-4 text-center">
          <Eyebrow tone="light">Zero third-party app tax</Eyebrow>
          <h2 id="native-title" className="display-section max-w-[1060px]">
            Reviews, add-ons and your data. No extra cost.
          </h2>
          <p className="max-w-[780px] text-lg leading-[1.5] text-fg-muted sm:text-xl">
            No paid review app, no add-on plugin, no export tool. The things other platforms sell as
            extras come with every ShopsYard store.
          </p>
        </div>
        <div className="grid gap-[26px] lg:grid-cols-3">
          <article className="flex min-h-[520px] flex-col justify-between gap-8 rounded-[var(--radius-lg)] border-[1.5px] border-ember bg-ink px-7 py-8 text-fg-inverse shadow-[var(--shadow-float)]">
            <Top
              dark
              icon={<IconBadge icon={Star} />}
              chip={<Chip>Free · Live now</Chip>}
              title="Product reviews"
              text="Star ratings, photo reviews, review-request emails and moderation come with the free ShopsYard Reviews app."
            />
            <div className="flex h-[210px] flex-col justify-between rounded-[var(--radius-md)] bg-paper p-[18px] text-fg">
              <div className="flex items-center justify-between">
                <span aria-hidden className="text-[15px] font-bold text-star">
                  ★★★★★
                </span>
                <Chip className="px-2 py-[3px]">No app needed</Chip>
              </div>
              <figure className="flex flex-col gap-1.5 rounded-[var(--radius-sm)] bg-paper-2 px-3 py-2.5">
                <blockquote className="text-sm leading-5">
                  &ldquo;Fabric feels incredible. Already ordered a second color.&rdquo;
                </blockquote>
                <figcaption className="text-xs font-medium leading-4 text-fg-muted">
                  Example review on a product page
                </figcaption>
              </figure>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium leading-4 text-fg-muted">
                  Monthly review app cost
                </span>
                <span className="text-[15px] font-semibold leading-5 text-emerald">$0 / month</span>
              </div>
            </div>
          </article>
          <article className="flex min-h-[520px] flex-col justify-between gap-8 rounded-[var(--radius-lg)] border border-line bg-paper px-7 py-8 shadow-[var(--shadow-soft)]">
            <Top
              icon={<IconBadge icon={Gift} tone="light" />}
              chip={<Chip tone="ember">Built in</Chip>}
              title="Paid product add-ons"
              text="Offer gift wrap, tailoring or priority packing right on the product page. The price is added in the cart."
            />
            <div className="flex h-[210px] flex-col justify-between rounded-[var(--radius-md)] bg-paper-2 p-[18px]">
              <div className="flex items-center justify-between leading-5">
                <span className="text-sm font-semibold">Midnight Velvet Abaya</span>
                <span className="text-sm text-fg-muted">$129.00</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Opt>Standard packing</Opt>
                <Opt active>Gift wrap +$8</Opt>
                <Opt>Priority +$5</Opt>
              </div>
              <div className="flex items-center justify-between rounded-[var(--radius-sm)] bg-ember-soft px-3 py-2.5">
                <span className="text-xs font-medium leading-4 text-ember">With gift wrap</span>
                <span className="text-[15px] font-semibold leading-5">Total $137.00</span>
              </div>
            </div>
          </article>
          <article className="flex min-h-[520px] flex-col justify-between gap-8 rounded-[var(--radius-lg)] border border-line bg-paper px-7 py-8 shadow-[var(--shadow-soft)]">
            <Top
              icon={<IconBadge icon={FileSpreadsheet} tone="light" />}
              chip={<Chip tone="ember">Built in</Chip>}
              title="CSV import & export"
              text="Bring your catalog over from Shopify or WooCommerce, and export products, customers, orders and inventory any time."
            />
            <div className="flex h-[210px] flex-col justify-between rounded-[var(--radius-md)] bg-paper-2 p-[18px]">
              {[
                ["products.csv", "Imported", "emerald"],
                ["customers.csv", "Exported", "neutral"],
                ["orders.csv", "Exported", "neutral"],
              ].map(([n, s, t]) => (
                <div
                  key={n}
                  className="flex items-center justify-between rounded-[var(--radius-sm)] bg-paper px-3 py-2"
                >
                  <span className="text-sm leading-5">{n}</span>
                  <Chip tone={t as "emerald" | "neutral"}>{s}</Chip>
                </div>
              ))}
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

function Top({
  icon,
  chip,
  title,
  text,
  dark = false,
}: {
  icon: React.ReactNode;
  chip: React.ReactNode;
  title: string;
  text: string;
  dark?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between">
        {icon}
        {chip}
      </div>
      <h3 className="heading-md">{title}</h3>
      <p className={`text-base leading-[25px] ${dark ? "text-fg-inverse-muted" : "text-fg-muted"}`}>
        {text}
      </p>
    </div>
  );
}
