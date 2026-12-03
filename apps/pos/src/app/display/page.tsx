"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, MonitorSmartphone } from "lucide-react";
import { formatMoney } from "@cartforge/validation";
import { QrCode } from "@/components/qr-code";
import { type DisplayState, watchDisplay } from "@/lib/display";

/**
 * Customer-facing display (POS-4). Open it in a second window on the register (dragged to
 * a screen facing the customer): it follows the sale, and shows the QR when the customer
 * pays by phone.
 */
export default function CustomerDisplay() {
  const [s, setS] = useState<DisplayState | null>(null);
  const [linked, setLinked] = useState(false);
  useEffect(
    () =>
      watchDisplay((next) => {
        setLinked(true);
        setS(next);
      }),
    [],
  );
  useEffect(() => {
    document.title = "Customer screen · ShopsYard POS";
  }, []);

  const fmt = (minor: number) => (s ? formatMoney(minor, s.currency, s.locale) : "");

  if (!s)
    return (
      <main className="grid min-h-dvh place-items-center p-8 text-center">
        <div className="flex max-w-md flex-col items-center gap-3">
          <MonitorSmartphone aria-hidden className="size-12 text-fg-muted" />
          <h1 className="text-2xl font-semibold">Customer screen</h1>
          <p className="text-fg-muted">
            {linked
              ? "Waiting for the register…"
              : "Keep the register open in another window on this device. This screen follows it."}
          </p>
        </div>
      </main>
    );

  return (
    <main className="flex min-h-dvh flex-col bg-bg p-6 text-lg" data-testid="customer-display">
      <header className="mb-4 flex items-center gap-3">
        {s.logo_url && <img src={s.logo_url} alt="" className="h-10 w-auto" />}
        <h1 className="text-2xl font-semibold">{s.store}</h1>
      </header>
      {s.done ? (
        <section className="grid flex-1 place-items-center text-center" aria-live="polite">
          <div>
            <CheckCircle2 aria-hidden className="mx-auto size-16 text-success" />
            <p className="mt-3 text-4xl font-bold">Thank you!</p>
            {s.done.change_minor > 0 && (
              <p className="mt-2 text-2xl">Your change: {fmt(s.done.change_minor)}</p>
            )}
          </div>
        </section>
      ) : s.pay ? (
        <section
          className="grid flex-1 place-items-center text-center"
          aria-live="polite"
          aria-label="Pay by phone"
        >
          {s.pay.status === "paid" ? (
            <div>
              <CheckCircle2 aria-hidden className="mx-auto size-16 text-success" />
              <p className="mt-3 text-3xl font-bold">Paid, thank you!</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4">
              <p className="text-3xl font-bold">{fmt(s.pay.amount_minor)}</p>
              <QrCode
                value={s.pay.url}
                label={`QR code to pay with ${s.pay.provider}`}
                className="size-72"
              />
              <p>
                Scan with your phone camera and pay with <strong>{s.pay.provider}</strong>.
              </p>
              {s.pay.status === "failed" && (
                <p className="text-danger">That didn&apos;t go through. Scan again to retry.</p>
              )}
            </div>
          )}
        </section>
      ) : s.lines.length === 0 ? (
        <section className="grid flex-1 place-items-center text-center">
          <p className="text-3xl font-semibold">Welcome</p>
        </section>
      ) : (
        <section className="flex flex-1 flex-col" aria-label="Your items">
          <ul className="flex-1 divide-y divide-border overflow-y-auto">
            {s.lines.map((l, i) => (
              <li key={i} className="flex items-baseline gap-3 py-2">
                <span className="w-10 text-fg-muted tabular-nums">{l.quantity}×</span>
                <span className="flex-1">
                  {l.title}
                  {l.detail && <span className="block text-sm text-fg-muted">{l.detail}</span>}
                </span>
                <span className="tabular-nums">{fmt(l.total_minor)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-4 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 border-t border-border pt-4">
            <dt>Subtotal</dt>
            <dd className="text-right tabular-nums">{fmt(s.subtotal_minor)}</dd>
            {s.discount_minor > 0 && (
              <>
                <dt>Discount</dt>
                <dd className="text-right tabular-nums">−{fmt(s.discount_minor)}</dd>
              </>
            )}
            {s.tax_minor > 0 && (
              <>
                <dt>Tax</dt>
                <dd className="text-right tabular-nums">{fmt(s.tax_minor)}</dd>
              </>
            )}
            <dt className="text-3xl font-bold">Total</dt>
            <dd className="text-right text-3xl font-bold tabular-nums" data-testid="display-total">
              {fmt(s.total_minor)}
            </dd>
          </dl>
        </section>
      )}
    </main>
  );
}
