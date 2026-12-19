"use client";

import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/money";

/** Sent by the information step with the delivery option picked there (or null). */
export const DELIVERY_PICK_EVENT = "cf:delivery-pick";

type Pick = { name: string; price_minor: number } | null;

let lastPick: Pick | undefined;

/** Tells the order summary which delivery option is picked (kept for late listeners). */
export function announceDeliveryPick(pick: Pick | undefined) {
  lastPick = pick;
  window.dispatchEvent(new CustomEvent(DELIVERY_PICK_EVENT, { detail: pick }));
}

function usePick(): Pick | undefined {
  // undefined until the information step says what's picked: show the saved values.
  const [pick, setPick] = useState<Pick | undefined>(undefined);
  useEffect(() => {
    const on = (e: Event) => setPick((e as CustomEvent<Pick | undefined>).detail);
    if (lastPick !== undefined) setPick(lastPick);
    window.addEventListener(DELIVERY_PICK_EVENT, on);
    return () => window.removeEventListener(DELIVERY_PICK_EVENT, on);
  }, []);
  return pick;
}

/** The summary's delivery row: what's saved on the checkout, or the option being picked. */
export function DeliveryRow({
  label,
  value,
  currency,
  locale,
}: {
  label: string;
  value: React.ReactNode;
  currency: string;
  locale?: string;
}) {
  const pick = usePick();
  return (
    <div className="flex justify-between">
      <dt>{pick ? "Delivery" : label}</dt>
      <dd data-testid="summary-delivery">
        {pick
          ? pick.price_minor === 0
            ? "Free"
            : formatMoney(pick.price_minor, currency, locale)
          : value}
      </dd>
    </div>
  );
}

/**
 * The total, with the picked option's price in place of the saved one. Only where that is
 * exact (`live`): no tax added on top of prices, and no free-shipping discount.
 */
export function LiveTotal({
  totalMinor,
  savedShippingMinor,
  live,
  currency,
  locale,
}: {
  totalMinor: number;
  savedShippingMinor: number | null;
  live: boolean;
  currency: string;
  locale?: string;
}) {
  const pick = usePick();
  const minor =
    live && pick ? totalMinor - (savedShippingMinor ?? 0) + pick.price_minor : totalMinor;
  const shown = formatMoney(minor, currency, locale);
  return (
    <>
      {/* The code clarifies "$"-style symbols; skip it when the price already shows it. */}
      {!shown.includes(currency) && (
        <span className="mr-1 text-xs font-normal text-muted">{currency}</span>
      )}
      {shown}
    </>
  );
}
