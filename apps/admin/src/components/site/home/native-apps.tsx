import { Gift, Repeat, Star } from "lucide-react";
import { Chip, Eyebrow, IconBadge, Opt } from "../ui";

/** "Section — Built-In Reviews, Subscriptions & Bundles". */
export function NativeApps() {
  return (
    <section aria-labelledby="native-title" className="band-rise bg-paper-2 text-fg">
      <div className="container-x flex flex-col gap-14 py-20 sm:py-28">
        <div className="flex flex-col items-center gap-4 text-center">
          <Eyebrow tone="light">Zero third-party app tax</Eyebrow>
          <h2 id="native-title" className="display-section max-w-[1060px]">
            Built-in reviews. Subscriptions &amp; bundles coming soon.
          </h2>
          <p className="max-w-[780px] text-lg leading-[1.5] text-fg-muted sm:text-xl">
            No paid review app required—verified buyer ratings are built directly into ShopsYard
            from day one, with native subscriptions and product bundles launching soon.
          </p>
        </div>
        <div className="grid gap-[26px] lg:grid-cols-3">
          <article className="flex min-h-[520px] flex-col justify-between gap-8 rounded-[var(--radius-lg)] border-[1.5px] border-ember bg-ink px-7 py-8 text-fg-inverse shadow-[var(--shadow-float)]">
            <Top
              dark
              icon={<IconBadge icon={Star} />}
              chip={<Chip>Built-in · Live now</Chip>}
              title="Built-in product reviews"
              text="Unlike platforms requiring paid review apps, verified star ratings, photo reviews, and moderation are native to ShopsYard."
            />
            <div className="flex h-[210px] flex-col justify-between rounded-[var(--radius-md)] bg-paper p-[18px] text-fg">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="text-[13px] font-bold text-star">
                    ★★★★★
                  </span>
                  <span className="text-[15px] font-semibold leading-5">4.9 (142)</span>
                </span>
                <Chip className="px-2 py-[3px]">No app needed</Chip>
              </div>
              <figure className="flex flex-col gap-1.5 rounded-[var(--radius-sm)] bg-paper-2 px-3 py-2.5">
                <blockquote className="text-sm leading-5">
                  &ldquo;Fabric feels incredible—already ordered a second color.&rdquo;
                </blockquote>
                <figcaption className="text-xs font-medium leading-4 text-fg-muted">
                  Mariam A. · Verified Buyer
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
              icon={<IconBadge icon={Repeat} tone="light" />}
              chip={<Chip tone="ember">Coming soon</Chip>}
              title="Native subscriptions"
              text="Offer recurring deliveries and Subscribe & Save discounts built straight into checkout—no third-party billing apps."
            />
            <div className="flex h-[210px] flex-col justify-between rounded-[var(--radius-md)] bg-paper-2 p-[18px]">
              <div className="flex items-center justify-between rounded-[var(--radius-sm)] border-[1.5px] border-ember bg-paper px-3 py-2.5 leading-5">
                <span className="flex items-center gap-2 text-sm">
                  <span aria-hidden className="size-2 rounded-full bg-ink" />
                  Subscribe &amp; Save 15%
                </span>
                <span className="text-[15px] font-semibold text-ember">$34 / mo</span>
              </div>
              <div className="flex gap-1.5">
                <Opt>2 weeks</Opt>
                <Opt active>30 days</Opt>
                <Opt>60 days</Opt>
              </div>
              <div className="flex items-center justify-between text-xs font-medium leading-4">
                <span className="text-fg-muted">Customer portal included</span>
                <span className="text-ember">Skip or pause anytime</span>
              </div>
            </div>
          </article>
          <article className="flex min-h-[520px] flex-col justify-between gap-8 rounded-[var(--radius-lg)] border border-line bg-paper px-7 py-8 shadow-[var(--shadow-soft)]">
            <Top
              icon={<IconBadge icon={Gift} tone="light" />}
              chip={<Chip tone="ember">Coming soon</Chip>}
              title="Built-in product bundles"
              text="Sell curated kits, mix-and-match sets, and Frequently Bought Together offers with automatic bundle pricing."
            />
            <div className="flex h-[210px] flex-col justify-between rounded-[var(--radius-md)] bg-paper-2 p-[18px]">
              {[
                ["Tailored Wool Coat", "$120.00"],
                ["Cashmere Knit Scarf", "$45.00"],
              ].map(([n, p]) => (
                <div
                  key={n}
                  className="flex items-center justify-between rounded-[var(--radius-sm)] bg-paper px-3 py-2"
                >
                  <span className="text-sm leading-5">+&nbsp;&nbsp;{n}</span>
                  <span className="text-xs font-medium leading-4 text-fg-muted">{p}</span>
                </div>
              ))}
              <div className="flex items-center justify-between rounded-[var(--radius-sm)] bg-ember-soft px-3 py-2.5">
                <span className="text-xs font-medium leading-4 text-ember">
                  Bundle discount · −20%
                </span>
                <span className="text-[15px] font-semibold leading-5">Total $132.00</span>
              </div>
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
