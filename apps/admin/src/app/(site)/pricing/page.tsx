import type { Metadata } from "next";
import { Check, CircleCheck, Download, Minus, Percent, ShieldCheck, Star } from "lucide-react";
import { Faq } from "@/components/site/faq";
import { FinalCta } from "@/components/site/final-cta";
import { PricingPlans } from "@/components/site/pricing-plans";
import { ButtonLink, EyebrowPill } from "@/components/site/ui";
import { BETA, COMPARISON, LICENSE, PLANS, PRICING_FAQ, money } from "@/lib/site/plans";
import { LICENSE_URL, SIGNUP_URL } from "@/lib/site/site";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Simple Cloud plans with 0% ShopsYard transaction fees, free during the beta, or a one-time self-hosted license.",
  alternates: { canonical: "/pricing" },
};

const INCLUDED = [
  {
    icon: Star,
    title: "Reviews app ($0/mo)",
    text: "Collect star ratings and photo reviews with the free Reviews app instead of paying for a third-party one.",
  },
  {
    icon: Percent,
    title: "0% platform transaction fee",
    text: "Keep 100% of bank transfer and cash-on-delivery orders, and pay only your provider's standard card or wallet fee.",
  },
  {
    icon: ShieldCheck,
    title: "Stock hold & managed hosting",
    text: "Stock is reserved during checkout to stop overselling, with SSL, hosting and backups handled for you.",
  },
  {
    icon: Download,
    title: "Full data portability",
    text: "Export your products, customers, orders and inventory any time, with zero lock-in.",
  },
];

export default function Pricing() {
  const licenseHref = LICENSE_URL === "/pricing#self-hosted" ? "/self-hosted" : LICENSE_URL;
  return (
    <>
      <section
        aria-labelledby="pricing-title"
        className="relative isolate overflow-hidden bg-ink text-fg-inverse"
      >
        <div
          aria-hidden
          className="absolute inset-0 -z-10"
          style={{
            background:
              "radial-gradient(40% 35% at 0% 25%, rgb(194 65 12 / 0.3), transparent 72%), radial-gradient(45% 30% at 50% 100%, rgb(194 65 12 / 0.18), transparent 75%)",
          }}
        />
        <div className="container-x flex flex-col items-center gap-12 pb-24 pt-16 sm:pt-20">
          <div className="flex max-w-[1040px] flex-col items-center gap-6 text-center">
            <EyebrowPill>Simple pricing{BETA ? " · free during beta" : ""}</EyebrowPill>
            <h1 id="pricing-title" className="display-feature">
              Start free today.
              <br />
              Zero fees. <span className="text-ember-bright">Scale anytime.</span>
            </h1>
            <p className="max-w-[680px] text-lg leading-[1.5] text-[#c4c4ca] sm:text-xl sm:leading-[30px]">
              Every Cloud plan includes themes, the Reviews app and local gateways.
              {BETA ? " Free during beta, no credit card needed." : ""}
            </p>
          </div>
          <PricingPlans />
          <ul className="flex flex-wrap justify-center gap-x-2 text-[13px] leading-5 text-fg-inverse-muted">
            {[
              "0% ShopsYard transaction fee",
              "No credit card needed",
              "Change plans or export any time",
            ].map((p, i) => (
              <li key={p} className="flex items-center gap-2">
                {i > 0 && <span aria-hidden>·</span>}
                {p}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="included-title" className="band-rise bg-[#f7f5f1] text-fg">
        <div className="container-x flex flex-col gap-10 pb-24 pt-16 sm:pt-20">
          <div className="flex flex-col gap-3">
            <p className="text-xs font-bold uppercase tracking-[0.06em] text-ember">
              Included at $0 extra on every plan
            </p>
            <h2 id="included-title" className="heading-xl max-w-[760px] text-[#0c0c0c]">
              Every store gets the complete commerce stack, without app tax.
            </h2>
          </div>
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {INCLUDED.map(({ icon: Icon, title, text }) => (
              <li
                key={title}
                className="flex flex-col gap-3 rounded-[18px] border border-[#e8e4dd] bg-paper p-6"
              >
                <span
                  aria-hidden
                  className="flex size-11 items-center justify-center rounded-xl bg-[#fbe9e2] text-ember"
                >
                  <Icon className="size-5" strokeWidth={1.75} />
                </span>
                <h3 className="font-display text-xl font-bold leading-[26px]">{title}</h3>
                <p className="text-sm leading-[21px] text-[#5c5957]">{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section
        id="compare"
        aria-labelledby="compare-title"
        className="scroll-mt-16 bg-paper py-16 text-fg sm:py-24"
      >
        <div className="container-x overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <caption className="sr-only">Features of each Cloud plan</caption>
            <thead>
              <tr>
                <th scope="col" className="pb-10 pr-6 align-bottom font-normal">
                  <span
                    id="compare-title"
                    className="block font-display text-[34px] font-bold leading-tight tracking-[-0.015em] text-[#0c0c0c] sm:text-[42px]"
                  >
                    Compare Cloud plans
                  </span>
                  <span className="mt-1 block text-[15px] text-fg-muted">
                    {BETA
                      ? "All Cloud plans are free during beta. Compare limits as you grow."
                      : "Compare limits as you grow."}
                  </span>
                </th>
                {PLANS.map((p) => (
                  <th key={p.key} scope="col" className="w-[19%] px-2 pb-10 align-bottom">
                    <span
                      className={`flex flex-col items-center gap-1.5 rounded-2xl px-4 py-4 ${p.highlight ? "bg-[#fbefe9]" : ""}`}
                    >
                      <span className="font-display text-xl font-bold">{p.name}</span>
                      <span
                        className={`text-xs font-medium ${p.highlight ? "text-ember" : "text-fg-muted"}`}
                      >
                        {BETA ? "$0/mo in beta" : `${money(p.monthly)}/mo`}
                      </span>
                      <a
                        href={SIGNUP_URL}
                        className={`mt-1.5 w-full rounded-full px-4 py-2 text-center text-[13px] font-semibold ${
                          p.highlight
                            ? "bg-ember text-white hover:bg-ember-hover"
                            : "border border-line hover:bg-paper-2"
                        }`}
                      >
                        Start for free
                      </a>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            {COMPARISON.map((g) => (
              <tbody key={g.group}>
                <tr>
                  <th
                    scope="colgroup"
                    colSpan={PLANS.length + 1}
                    className="pb-2 pt-6 font-display text-lg font-bold"
                  >
                    {g.group}
                  </th>
                </tr>
                {g.rows.map(([label, ...cells]) => (
                  <tr key={label} className="border-b border-[#ececec]">
                    <th scope="row" className="py-3.5 pr-6 font-normal text-[#3f3f46]">
                      {label}
                    </th>
                    {cells.map((c, i) => (
                      <td key={i} className="px-2 py-3.5 text-center font-semibold">
                        {c === true ? (
                          <CircleCheck
                            aria-label="Included"
                            className="mx-auto size-5 fill-emerald text-white"
                          />
                        ) : c === false ? (
                          <Minus
                            aria-label="Not included"
                            className="mx-auto size-4 text-fg-muted/50"
                          />
                        ) : (
                          c
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </section>

      <section
        id="self-hosted"
        aria-labelledby="self-hosted-title"
        className="scroll-mt-16 bg-paper pb-24 text-fg"
      >
        <div className="container-x">
          <div className="grid gap-10 rounded-[24px] bg-ink p-8 text-fg-inverse sm:p-12 lg:grid-cols-[1fr_1.1fr] lg:items-center">
            <div className="flex flex-col items-start gap-5">
              <p className="text-xs font-bold uppercase tracking-[0.06em] text-[#f07036]">
                Prefer to run it yourself?
              </p>
              <h2 id="self-hosted-title" className="heading-xl">
                {LICENSE.name}
              </h2>
              <p className="text-[17px] leading-[26px] text-fg-inverse-muted">{LICENSE.blurb}</p>
              <p className="flex items-baseline gap-2">
                <span className="font-display text-5xl font-bold">{money(LICENSE.price)}</span>
                <span className="text-fg-inverse-muted">USD, one time</span>
              </p>
              <div className="flex flex-wrap gap-3">
                <ButtonLink href={licenseHref}>Get a license</ButtonLink>
                <ButtonLink href="/self-hosted" variant="glass">
                  How self-hosting works
                </ButtonLink>
              </div>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {LICENSE.features.map((f) => (
                <li key={f} className="flex gap-2.5 text-[15px] leading-[22px]">
                  <Check aria-hidden className="mt-0.5 size-5 shrink-0 text-ember-bright" />
                  {f}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <Faq
        eyebrow="Pricing FAQ"
        title="Questions about pricing"
        text="Everything you need to know about the free beta, payment fees, currencies and changing plans."
        items={PRICING_FAQ}
      />
      <FinalCta
        eyebrow={BETA ? "Free during beta" : "Start today"}
        title={["Your Cloud plan", "could be live today"]}
        text={
          BETA
            ? "Start on Starter, Growth or Scale for $0 during beta, with 0% ShopsYard fees and no credit card needed."
            : "Start on Starter, Growth or Scale with 0% ShopsYard transaction fees."
        }
        steps={[
          { title: "Start free with every Cloud tool", href: "#compare" },
          { title: "Keep 100% with 0% ShopsYard fee", href: "/payments" },
          { title: "Upgrade or export data anytime", href: "#faq" },
        ]}
      />
    </>
  );
}
