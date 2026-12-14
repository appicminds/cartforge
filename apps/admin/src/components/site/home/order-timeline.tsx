import Link from "next/link";
import { Check } from "lucide-react";
import { Chip, Eyebrow } from "../ui";

/** "Section — Know Every Order Inside Out": copy and metrics beside an order card. */
export function OrderTimeline() {
  return (
    <section
      id="manage"
      aria-labelledby="orders-title"
      className="band-rise bg-[#161412] text-fg-inverse"
    >
      <div className="container-x grid items-center gap-14 py-20 sm:py-28 lg:grid-cols-[540px_minmax(0,644px)] lg:justify-between">
        <div className="flex flex-col gap-7">
          <Eyebrow>For independent brands · Run your business</Eyebrow>
          <h2
            id="orders-title"
            className="font-display text-[36px] font-semibold leading-[1.08] tracking-[-0.025em] sm:text-5xl"
          >
            Know every
            <br />
            order inside out
          </h2>
          <p className="max-w-[520px] text-lg leading-[1.5] text-fg-inverse-muted sm:text-xl">
            Whether you sell from a studio, a warehouse or your living room, track payments,
            shipments, refunds and customer addresses in one clear timeline.
          </p>
          <dl className="flex flex-wrap gap-12 border-y border-white/[0.12] py-6">
            {[
              ["0%", "ShopsYard transaction fees"],
              ["100%", "Ownership of your store data"],
            ].map(([v, l]) => (
              <div key={l} className="flex flex-col-reverse gap-1.5">
                <dt className="eyebrow max-w-[230px] text-fg-inverse-muted">{l}</dt>
                <dd className="font-display text-5xl font-semibold leading-[52px] tracking-[-0.025em] text-ember-bright">
                  {v}
                </dd>
              </div>
            ))}
          </dl>
          <Link href="/pricing" className="text-[15px] font-semibold leading-5 hover:underline">
            See plans and pricing →
          </Link>
        </div>
        <div className="relative pb-24 lg:min-h-[480px] lg:pb-0">
          <article className="rounded-[var(--radius-lg)] bg-paper p-6 text-fg shadow-[var(--shadow-float)] sm:p-8 lg:ml-11">
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <h3 className="heading-md">Order #1042</h3>
                  <Chip>Paid</Chip>
                  <Chip tone="ember">Shipped</Chip>
                </div>
                <span className="heading-md">$129.00</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] bg-paper-2 px-4 py-3 leading-5">
                <span className="text-[15px] font-semibold">Mariam Al-Mansoor</span>
                <span className="text-sm text-fg-muted">London, UK · 3rd order</span>
              </div>
              <dl className="flex flex-col gap-2.5 border-b border-ink/[0.08] pb-3 pt-2 text-base">
                {[
                  ["Midnight Velvet Abaya (M · Black) × 1", "$115.00"],
                  ["Tracked Express Shipping", "$14.00"],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-4">
                    <dt className="leading-[25px]">{k}</dt>
                    <dd className="font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
              <ol className="flex flex-col gap-2.5">
                {[
                  ["Tracking #SY-88412 emailed to customer", "Just now", true],
                  ["Payment $129.00 captured via Stripe", "2h ago", false],
                  ["Order placed from noorstudio.com", "2h ago", false],
                ].map(([t, when, latest]) => (
                  <li key={t as string} className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-sm leading-5">
                      <span
                        aria-hidden
                        className={`size-2 shrink-0 rounded-full ${latest ? "bg-emerald" : "bg-ember"}`}
                      />
                      {t}
                    </span>
                    <span className="shrink-0 text-xs font-medium text-fg-muted">{when}</span>
                  </li>
                ))}
              </ol>
            </div>
          </article>
          <div className="float-slow absolute bottom-0 left-6 flex items-center gap-3 rounded-[var(--radius-md)] bg-ember py-3.5 pl-4 pr-5 shadow-[var(--shadow-float)] lg:bottom-auto lg:left-[224px] lg:top-[326px]">
            <span
              aria-hidden
              className="flex size-9 items-center justify-center rounded-[var(--radius-sm)] bg-paper text-ember"
            >
              <Check className="size-[18px]" strokeWidth={2.5} />
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-[15px] font-semibold leading-5">Order shipped</span>
              <span className="text-xs font-medium leading-4 text-white">
                Customer notified by email
              </span>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
