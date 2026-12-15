"use client";

import { useEffect, useState } from "react";
import { Banknote, CreditCard, Landmark, ReceiptText, RotateCcw, Wallet } from "lucide-react";
import {
  PAY_REGION_ORDER,
  PAY_REGIONS,
  TRANSFER_STEPS,
  guessPayRegion,
  type PayMethod,
  type PayRegion,
} from "@/lib/site/payment-regions";
import { Eyebrow } from "./ui";

const ICONS: Record<PayMethod["icon"], typeof Wallet> = {
  wallet: Wallet,
  card: CreditCard,
  cash: Banknote,
  receipt: ReceiptText,
  bank: Landmark,
  refund: RotateCcw,
};
const STORAGE_KEY = "sy-pay-region";

/** The visitor's region: their own choice, else a guess from the browser. */
function useRegion(): [PayRegion, (r: PayRegion) => void, boolean] {
  const [region, setRegion] = useState<PayRegion>("global");
  const [guessed, setGuessed] = useState(false);
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch {
      // Storage blocked (private mode): just guess again next visit.
    }
    if (saved && (PAY_REGION_ORDER as string[]).includes(saved)) {
      setRegion(saved as PayRegion);
      return;
    }
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const r = guessPayRegion(tz, navigator.languages ?? [navigator.language]);
    setRegion(r);
    setGuessed(r !== "global");
  }, []);
  const choose = (r: PayRegion) => {
    setRegion(r);
    setGuessed(false);
    try {
      localStorage.setItem(STORAGE_KEY, r);
    } catch {
      // Storage blocked (private mode): just guess again next visit.
    }
  };
  return [region, choose, guessed];
}

/**
 * "Payments where you sell": the methods for Pakistan, the Gulf or everywhere else,
 * picked from the visitor's time zone and switchable with the tabs.
 */
export function RegionalPayments({ id = "local-payments" }: { id?: string }) {
  const [region, choose, guessed] = useRegion();
  const c = PAY_REGIONS[region];
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-20 bg-espresso text-fg-inverse"
    >
      <div className="container-x flex flex-col items-center gap-10 py-20 sm:py-24">
        <div className="flex max-w-[820px] flex-col items-center gap-4 text-center">
          <Eyebrow>Payments where you sell</Eyebrow>
          <div
            role="tablist"
            aria-label="Where you sell"
            className="flex flex-wrap justify-center gap-1 rounded-full border border-line-dark bg-ink p-1"
          >
            {PAY_REGION_ORDER.map((r) => (
              <button
                key={r}
                type="button"
                role="tab"
                id={`${id}-tab-${r}`}
                aria-selected={r === region}
                aria-controls={`${id}-panel`}
                onClick={() => choose(r)}
                className={`rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                  r === region ? "bg-ember text-white" : "text-fg-inverse-muted hover:text-white"
                }`}
              >
                {PAY_REGIONS[r].tab}
              </button>
            ))}
          </div>
          {guessed && (
            <p className="text-xs text-fg-inverse-muted" data-testid="region-guess">
              Picked from your device&apos;s time zone. Choose another region above.
            </p>
          )}
        </div>
        <div
          id={`${id}-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${region}`}
          className="flex w-full flex-col items-center gap-10"
        >
          <div className="flex max-w-[820px] flex-col items-center gap-4 text-center">
            <h2 id={`${id}-title`} className="display-section">
              {c.title}
            </h2>
            <p className="text-lg leading-[1.5] text-fg-inverse-muted sm:text-xl">{c.text}</p>
          </div>
          <ul className="grid w-full gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {c.methods.map((m) => {
              const Icon = ICONS[m.icon];
              return (
                <li
                  key={m.name}
                  className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-line-dark bg-ink p-6"
                >
                  <span className="flex size-10 items-center justify-center rounded-[var(--radius-sm)] bg-ember-bright/15 text-ember-bright">
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <h3 className="heading-md">{m.name}</h3>
                  <p className="text-base leading-[25px] text-fg-inverse-muted">{m.text}</p>
                </li>
              );
            })}
          </ul>
          {c.transferSteps && (
            <div className="w-full rounded-[var(--radius-lg)] border border-ember/50 bg-[#1a120d] p-6 sm:p-8">
              <h3 className="heading-md">How a transfer with a screenshot works</h3>
              <ol className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {TRANSFER_STEPS.map((s, i) => (
                  <li key={s} className="flex gap-3">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ember text-sm font-semibold text-white">
                      {i + 1}
                    </span>
                    <span className="text-[15px] leading-6 text-fg-inverse">{s}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <p className="max-w-[820px] text-center text-sm leading-6 text-fg-inverse-muted">
            {c.note}
          </p>
        </div>
      </div>
    </section>
  );
}
