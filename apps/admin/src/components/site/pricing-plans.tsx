"use client";

import { useState } from "react";
import { ArrowDown, ArrowRight, CircleCheck } from "lucide-react";
import { FREE_PLANS, PLANS, YEARLY_DISCOUNT, money } from "@/lib/site/plans";
import { SIGNUP_URL } from "@/lib/site/site";

const yearlyPrice = (monthly: number) => Math.round(monthly * (1 - YEARLY_DISCOUNT));

/**
 * "Hero — Pricing & Cloud Plans": the yearly/monthly switch and the three dark
 * plan cards. While plans are free, every plan is $0 and the list price is struck through.
 */
export function PricingPlans({ compareHref = "#compare" }: { compareHref?: string }) {
  const [yearly, setYearly] = useState(true);
  const save = Math.round(YEARLY_DISCOUNT * 100);
  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-sm">
          <button
            type="button"
            role="switch"
            aria-checked={yearly}
            aria-label="Pay yearly"
            onClick={() => setYearly(!yearly)}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${yearly ? "bg-ember" : "bg-ink-3"}`}
          >
            <span
              aria-hidden
              className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${yearly ? "left-[22px]" : "left-0.5"}`}
            />
          </button>
          <span className="font-semibold text-fg-inverse">Pay yearly</span>
          <span className="rounded-full bg-[#123524] px-2.5 py-1 text-xs font-semibold text-[#4ade80]">
            Save {save}%
          </span>
          <span className="text-fg-inverse-muted">or billed monthly</span>
        </div>
        <a
          href={compareHref}
          className="inline-flex items-center gap-1 text-sm font-medium text-fg-inverse underline underline-offset-4 hover:text-white"
        >
          Compare all features{" "}
          {compareHref.startsWith("#") ? (
            <ArrowDown aria-hidden className="size-3.5" />
          ) : (
            <ArrowRight aria-hidden className="size-3.5" />
          )}
        </a>
      </div>

      <ul className="grid gap-5 lg:grid-cols-3">
        {PLANS.map((p) => {
          const price = yearly ? yearlyPrice(p.monthly) : p.monthly;
          const other = yearly
            ? `${money(p.monthly)}/mo billed monthly`
            : `${money(yearlyPrice(p.monthly))}/mo billed yearly`;
          return (
            <li
              key={p.key}
              className={`flex flex-col gap-6 rounded-[20px] p-7 text-fg-inverse ${
                p.highlight
                  ? "border-[1.5px] border-ember bg-[#1a120d] shadow-[0_30px_80px_-30px_rgb(194_65_12/0.45)]"
                  : "border border-[#303030] bg-[#161616]"
              }`}
            >
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-display text-[26px] font-bold leading-8">{p.name}</h2>
                  {p.highlight && (
                    <span className="rounded-full bg-ember px-3 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-white">
                      Most popular
                    </span>
                  )}
                </div>
                <p
                  className={`text-sm font-medium ${p.highlight ? "text-ember-bright" : "text-[#4ade80]"}`}
                >
                  {p.audience}
                </p>
              </div>
              <div className="flex flex-col gap-1">
                <p className="flex items-baseline gap-2.5">
                  {FREE_PLANS ? (
                    <>
                      <span className="font-display text-[44px] font-bold leading-none">$0</span>
                      <s className="font-display text-xl font-semibold text-fg-inverse-muted">
                        <span className="sr-only">Usually </span>
                        {money(price)}
                      </s>
                      <span className="sr-only">a month</span>
                    </>
                  ) : (
                    <>
                      <span className="font-display text-[44px] font-bold leading-none">
                        {money(price)}
                      </span>
                      <span className="text-sm text-fg-inverse-muted">/ month</span>
                    </>
                  )}
                </p>
                <p className="text-[13px] font-medium text-ember-bright">
                  {FREE_PLANS
                    ? `Free for now · ${other}`
                    : yearly
                      ? "Billed yearly"
                      : "Billed monthly"}
                </p>
              </div>
              <a
                href={SIGNUP_URL}
                className={`inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-[15px] font-semibold transition-colors ${
                  p.highlight
                    ? "bg-ember text-white hover:bg-ember-hover"
                    : "border border-[#3a3a3a] bg-[#222] text-white hover:bg-[#2c2c2c]"
                }`}
              >
                Start for free <ArrowRight aria-hidden className="size-4" />
              </a>
              <div className="flex flex-col gap-3 border-t border-white/10 pt-5">
                <p className="text-[13px] font-semibold text-fg-inverse-muted">{p.lead}</p>
                <ul className="flex flex-col gap-2.5">
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2.5 text-sm leading-5">
                      <CircleCheck
                        aria-hidden
                        className={`mt-px size-[18px] shrink-0 ${p.highlight ? "text-ember-bright" : "text-[#4ade80]"}`}
                      />
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
