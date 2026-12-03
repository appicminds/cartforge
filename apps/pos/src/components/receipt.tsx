"use client";

import type { PosBootstrap } from "@cartforge/types";
import type { SaleRecord } from "@/lib/db";
import { moneyFor } from "@/lib/money";
import { Barcode } from "@cartforge/ui";

const TENDER = { cash: "Cash", card: "Card", wallet: "Wallet / Raast" } as const;

/**
 * An 80 mm till receipt. Shown on screen, and printed through the browser's print. A gift
 * receipt leaves out prices and payment; both carry the barcode a return starts from.
 */
export function Receipt({
  sale,
  boot,
  gift = false,
}: {
  sale: SaleRecord;
  boot: PosBootstrap;
  gift?: boolean;
}) {
  const m = moneyFor(boot.store);
  const s = sale.data;
  const when = new Date(sale.sold_at).toLocaleString(boot.store.locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <div
      className="receipt mx-auto w-[72mm] font-mono text-[11px] leading-snug text-black"
      data-testid="receipt"
    >
      {boot.store.logo_url && (
        <img
          src={boot.store.logo_url}
          alt=""
          className="mx-auto mb-1 max-h-12 max-w-[48mm] grayscale"
        />
      )}
      <p className="text-center text-sm font-bold">{boot.store.name}</p>
      <p className="text-center">{boot.location.name}</p>
      {boot.register.receipt_header && (
        <p className="whitespace-pre-line text-center">{boot.register.receipt_header}</p>
      )}
      <hr className="my-1 border-dashed border-black" />
      {gift && <p className="text-center font-bold">GIFT RECEIPT</p>}
      <p>Receipt {sale.receipt_number}</p>
      <p>
        {when} · {sale.staff_name}
      </p>
      {sale.customer && <p>Customer: {sale.customer}</p>}
      <hr className="my-1 border-dashed border-black" />
      {s.lines.map((l, i) => (
        <div key={i} className="mb-0.5">
          <p>
            {l.product_title}
            {l.variant_title ? ` — ${l.variant_title}` : ""}
          </p>
          {gift ? (
            <p>× {l.quantity}</p>
          ) : (
            <p className="flex justify-between">
              <span>
                {l.quantity} × {m.format(l.unit_price_minor)}
              </span>
              <span>{m.format(l.quantity * l.unit_price_minor)}</span>
            </p>
          )}
          {!gift && (l.discount_minor ?? 0) > 0 && (
            <p className="flex justify-between">
              <span> Discount</span>
              <span>−{m.format(l.discount_minor ?? 0)}</span>
            </p>
          )}
        </div>
      ))}
      {!gift && (
        <>
          <hr className="my-1 border-dashed border-black" />
          <Row label="Subtotal" value={m.format(s.subtotal_minor)} />
          {s.discount_minor > 0 && (
            <Row label="Discount" value={`−${m.format(s.discount_minor)}`} />
          )}
          {s.tax_minor > 0 && (
            <Row
              label={`${boot.tax.label}${boot.tax.prices_include_tax ? " (included)" : ""}`}
              value={m.format(s.tax_minor)}
            />
          )}
          <Row label="TOTAL" value={m.format(s.total_minor)} bold />
          <hr className="my-1 border-dashed border-black" />
          {s.tenders.map((t, i) => (
            <div key={i}>
              <Row
                label={`${TENDER[t.kind]}${t.reference ? ` ${t.reference}` : ""}`}
                value={m.format(t.tendered_minor ?? t.amount_minor)}
              />
              {t.tendered_minor !== undefined && t.tendered_minor > t.amount_minor && (
                <Row label="Change" value={m.format(t.tendered_minor - t.amount_minor)} />
              )}
            </div>
          ))}
        </>
      )}
      {boot.register.receipt_footer && (
        <>
          <hr className="my-1 border-dashed border-black" />
          <p className="whitespace-pre-line text-center">{boot.register.receipt_footer}</p>
        </>
      )}
      <div className="mt-2">
        <Barcode value={sale.receipt_number} />
        <p className="text-center">{sale.receipt_number}</p>
      </div>
      {sale.order_number && <p className="text-center">Order #{sale.order_number}</p>}
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <p className={`flex justify-between gap-2 ${bold ? "text-sm font-bold" : ""}`}>
      <span>{label}</span>
      <span>{value}</span>
    </p>
  );
}

/** Prints only the given receipt (or report) on the till printer. */
export function printNow() {
  window.print();
}
