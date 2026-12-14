import Image from "next/image";
import { Chip, Eyebrow, Opt, Row } from "../ui";

const card =
  "flex flex-col justify-between gap-8 overflow-hidden rounded-[var(--radius-lg)] p-7 sm:p-9";
const light = `${card} border border-line bg-paper shadow-[var(--shadow-soft)]`;

/** "Section — Everything You Need To Sell": the bento of selling features. */
export function SellBento() {
  return (
    <section id="sell" aria-labelledby="sell-title" className="bg-paper-2 text-fg">
      <div className="container-x flex flex-col gap-14 py-20 sm:py-28">
        <div className="flex flex-col items-center gap-4 text-center">
          <Eyebrow tone="light">Built in, not bolted on</Eyebrow>
          <h2 id="sell-title" className="display-section max-w-[900px]">
            Everything you need to sell
          </h2>
        </div>
        <div className="flex flex-col gap-6">
          <div className="grid gap-6 lg:grid-cols-[720fr_496fr]">
            {/* Get paid every way */}
            <article
              id="payments"
              className={`${card} min-h-[496px] bg-ink text-fg-inverse shadow-[var(--shadow-float)]`}
            >
              <Copy
                dark
                title="Get paid every way"
                text="Cards through Stripe, local gateways, mobile wallets, bank transfer and cash on delivery. Online payments match their orders automatically."
              />
              <div className="flex flex-col gap-2.5 rounded-[var(--radius-md)] bg-paper px-5 py-[18px] text-fg">
                {[
                  ["CA", "Card", "Visa •••• 4242"],
                  ["MO", "Mobile wallet", "Paid in app"],
                  ["BA", "Bank transfer", "Marked paid"],
                  ["CO", "Cash on delivery", "Collected"],
                ].map(([code, name, note]) => (
                  <Row key={name}>
                    <span className="flex items-center gap-3">
                      <span
                        aria-hidden
                        className="flex size-[34px] items-center justify-center rounded-[var(--radius-sm)] bg-ember-soft text-xs font-medium text-ember"
                      >
                        {code}
                      </span>
                      <span className="flex flex-col gap-px">
                        <span className="text-[15px] font-semibold leading-5">{name}</span>
                        <span className="text-xs font-medium leading-4 text-fg-muted">{note}</span>
                      </span>
                    </span>
                    <Chip>Paid</Chip>
                  </Row>
                ))}
              </div>
            </article>

            {/* Promotions that work */}
            <article id="grow" className={`${light} min-h-[496px]`}>
              <Copy
                title="Promotions that work"
                text="Discount codes, automatic discounts and scheduled sales."
              />
              <div className="flex flex-col gap-4 rounded-[var(--radius-md)] bg-ember-soft p-[22px]">
                <div className="flex items-center justify-between rounded-[var(--radius-sm)] border border-line bg-paper py-1.5 pl-3.5 pr-1.5">
                  <span className="text-[15px] font-semibold leading-5">EID20</span>
                  <span className="rounded-[var(--radius-sm)] bg-ink px-4 py-2 text-xs font-medium leading-4 text-fg-inverse">
                    Apply
                  </span>
                </div>
                <div className="flex items-center justify-between leading-5 text-ember">
                  <span className="text-sm">20% off applied</span>
                  <span className="text-[15px] font-semibold">−$24.00</span>
                </div>
                <div className="flex items-center justify-between border-t border-ember/20 pt-3 font-semibold">
                  <span className="text-[15px] leading-5">Total</span>
                  <span className="heading-md">$96.00</span>
                </div>
              </div>
            </article>
          </div>

          <div className="grid gap-6 lg:grid-cols-[496fr_720fr]">
            {/* Sell across borders */}
            <article id="markets" className={`${light} min-h-[460px]`}>
              <Copy
                title="Sell across borders"
                text="Each market gets its own currency, prices and ways to pay."
              />
              <div className="flex h-[132px] items-center justify-center overflow-hidden rounded-[var(--radius-md)] bg-black py-2.5">
                <Image src="/site/art/globe.svg" alt="" width={220} height={126} />
              </div>
              <div className="flex flex-col gap-4 rounded-[var(--radius-md)] bg-paper-2 p-5">
                <div className="flex items-center justify-between gap-3 font-semibold">
                  <span className="text-[15px] leading-5">Midnight Velvet Abaya</span>
                  <span className="heading-md text-ember">£52.99</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Opt>USD $66.99</Opt>
                  <Opt active>GBP £52.99</Opt>
                  <Opt>EUR €61.99</Opt>
                  <Opt>AED 245</Opt>
                </div>
              </div>
            </article>

            {/* A checkout made for phones */}
            <article
              className={`${light} min-h-[460px] pb-0 sm:flex-row sm:items-center sm:pb-0 sm:pr-9`}
            >
              <div className="pb-0 sm:max-w-[290px] sm:pb-9">
                <Copy
                  title="A checkout made for phones"
                  text="One page, saved details for returning customers, and stock held while they pay, so you never oversell."
                />
              </div>
              <div className="mx-auto w-[290px] shrink-0 self-end pt-6">
                <div className="flex h-[380px] flex-col rounded-t-[22px] bg-ink px-1.5 pt-1.5">
                  <div className="flex flex-1 flex-col gap-2.5 rounded-t-2xl bg-paper px-3 py-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium leading-4">Noor Studio</span>
                      <Chip className="px-1.5 py-0.5">SSL</Chip>
                    </div>
                    <div className="flex flex-col gap-[3px] rounded-[var(--radius-sm)] bg-paper-2 px-2.5 py-2">
                      <span className="text-xs font-medium leading-4 text-ember">
                        Saved details
                      </span>
                      <span className="text-sm leading-5">Mariam A.</span>
                      <span className="text-xs font-medium leading-4 text-fg-muted">
                        24 Baker St, London
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-[var(--radius-sm)] bg-ember-soft px-2.5 py-1.5 text-xs font-medium leading-4 text-ember">
                      <span>Stock held</span>
                      <span>09:45</span>
                    </div>
                    <dl className="flex flex-col gap-1 py-2 text-xs font-medium leading-4">
                      <div className="flex justify-between">
                        <dt className="text-fg-muted">Velvet Abaya</dt>
                        <dd>$96.00</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-fg-muted">Shipping</dt>
                        <dd className="text-emerald">Free</dd>
                      </div>
                    </dl>
                    <span className="flex items-center justify-center rounded-full bg-ember py-2.5 text-sm leading-5 text-white">
                      Pay $96.00
                    </span>
                  </div>
                </div>
              </div>
            </article>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <SmallCard
              title="Custom domains & automatic SSL"
              text="Connect your own domain in minutes with automatic HTTPS certificates and zero configuration."
              value="noorstudio.com"
              chip={<Chip>SSL Active</Chip>}
            />
            <SmallCard
              title="Built-in blog & SEO"
              text="Publish stories and lookbooks with clean URLs, meta tags, and fast search indexing."
              value="/journal/autumn-velvet-edit"
              chip={<Chip tone="ember">Published</Chip>}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function Copy({ title, text, dark = false }: { title: string; text: string; dark?: boolean }) {
  return (
    <div className="flex flex-col gap-2.5">
      <h3 className="heading-lg">{title}</h3>
      <p className={`text-base leading-[25px] ${dark ? "text-fg-inverse-muted" : "text-fg-muted"}`}>
        {text}
      </p>
    </div>
  );
}

function SmallCard({
  title,
  text,
  value,
  chip,
}: {
  title: string;
  text: string;
  value: string;
  chip: React.ReactNode;
}) {
  return (
    <article
      className={`flex min-h-[220px] flex-col justify-between gap-6 rounded-[var(--radius-lg)] border border-line bg-paper px-7 py-8 shadow-[var(--shadow-soft)] sm:px-9`}
    >
      <div className="flex flex-col gap-2">
        <h3 className="heading-md">{title}</h3>
        <p className="text-base leading-[25px] text-fg-muted">{text}</p>
      </div>
      <Row className="bg-paper-2 px-3.5 py-2.5">
        <span className="truncate text-sm leading-5">{value}</span>
        {chip}
      </Row>
    </article>
  );
}
