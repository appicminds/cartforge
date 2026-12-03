import type { PosBootstrap } from "@cartforge/types";
import type { SaleRecord } from "./db";
import { moneyFor } from "./money";

/**
 * ESC/POS (POS-4): the command language of thermal receipt printers (Epson, Xprinter,
 * Rongta, Sunmi…). Receipts go straight to the printer over USB or Bluetooth, with no
 * print dialog, and the same printer opens the cash drawer plugged into it.
 */

const ESC = 0x1b;
const GS = 0x1d;

/** Printers speak an 8-bit code page; keep receipts to plain ASCII so every model agrees. */
export function toAscii(text: string): string {
  return text
    .replace(/[\u2012-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u00d7/g, "x")
    .replace(/\u20a8/g, "Rs")
    .replace(/\u20ac/g, "EUR")
    .replace(/\u00a3/g, "GBP")
    .replace(/[\u00a0\u202f\u2009]/g, " ")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e\n]/g, "?");
}

/** The pulse that opens a cash drawer on the printer's drawer port (pin 2). */
export const DRAWER_KICK = [ESC, 0x70, 0x00, 0x19, 0xfa] as const;

export class EscPos {
  private out: number[] = [ESC, 0x40]; // initialise

  constructor(readonly columns = 48) {}

  private raw(...b: number[]) {
    this.out.push(...b);
    return this;
  }

  align(a: "left" | "center" | "right") {
    return this.raw(ESC, 0x61, a === "left" ? 0 : a === "center" ? 1 : 2);
  }

  bold(on: boolean) {
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }

  /** Double width/height for the store name and the total. */
  big(on: boolean) {
    return this.raw(GS, 0x21, on ? 0x11 : 0x00);
  }

  text(s: string) {
    for (const c of toAscii(s)) this.out.push(c.charCodeAt(0));
    return this;
  }

  line(s = "") {
    return this.text(s).raw(0x0a);
  }

  /** Long text wrapped at word boundaries to the paper width. */
  wrap(s: string, width = this.columns) {
    for (const para of toAscii(s).split("\n")) {
      let cur = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        if (cur && cur.length + 1 + word.length > width) {
          this.line(cur);
          cur = "";
        }
        cur = cur ? `${cur} ${word}` : word.slice(0, width);
      }
      this.line(cur);
    }
    return this;
  }

  /** Label on the left, amount on the right. */
  row(label: string, value: string, width = this.columns) {
    const v = toAscii(value);
    let l = toAscii(label);
    if (l.length + v.length + 1 > width) l = l.slice(0, Math.max(0, width - v.length - 1));
    return this.line(`${l}${" ".repeat(width - l.length - v.length)}${v}`);
  }

  rule() {
    return this.line("-".repeat(this.columns));
  }

  feed(n = 1) {
    return this.raw(ESC, 0x64, n);
  }

  /** Code 128 (set B), with the number printed under it. */
  barcode(value: string) {
    const data = [...toAscii(value)].map((c) => c.charCodeAt(0));
    return this.raw(GS, 0x68, 60) // height in dots
      .raw(GS, 0x77, 2) // module width
      .raw(GS, 0x48, 2) // human-readable text below
      .raw(GS, 0x6b, 73, data.length + 2, 0x7b, 0x42, ...data)
      .raw(0x0a);
  }

  drawer() {
    return this.raw(...DRAWER_KICK);
  }

  /** Feed past the tear bar and cut (partial cut; printers without a cutter ignore it). */
  cut() {
    return this.feed(3).raw(GS, 0x56, 0x42, 0x00);
  }

  bytes(): Uint8Array {
    return Uint8Array.from(this.out);
  }
}

const TENDER = { cash: "Cash", card: "Card", wallet: "Wallet / Raast" } as const;

/** The sale's receipt as printer commands, the same content as the on-screen receipt. */
export function receiptBytes(
  sale: SaleRecord,
  boot: PosBootstrap,
  opts: { columns?: number; gift?: boolean; drawer?: boolean } = {},
): Uint8Array {
  const p = new EscPos(opts.columns ?? 48);
  const m = moneyFor(boot.store);
  const s = sale.data;
  const when = new Date(sale.sold_at).toLocaleString(boot.store.locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  // The drawer opens first, while the receipt prints.
  if (opts.drawer) p.drawer();
  p.align("center")
    .bold(true)
    .big(true)
    .wrap(boot.store.name, Math.floor(p.columns / 2));
  p.big(false).bold(false).line(boot.location.name);
  if (boot.register.receipt_header) p.wrap(boot.register.receipt_header);
  p.align("left").rule();
  if (opts.gift) p.align("center").bold(true).line("GIFT RECEIPT").bold(false).align("left");
  p.line(`Receipt ${sale.receipt_number}`);
  p.line(`${when} - ${sale.staff_name}`);
  if (sale.customer) p.line(`Customer: ${sale.customer}`);
  p.rule();
  for (const l of s.lines) {
    p.wrap(`${l.product_title}${l.variant_title ? ` - ${l.variant_title}` : ""}`);
    if (opts.gift) p.line(`  x ${l.quantity}`);
    else {
      p.row(
        `  ${l.quantity} x ${m.format(l.unit_price_minor)}`,
        m.format(l.quantity * l.unit_price_minor),
      );
      if ((l.discount_minor ?? 0) > 0) p.row("  Discount", `-${m.format(l.discount_minor ?? 0)}`);
    }
  }
  if (!opts.gift) {
    p.rule().row("Subtotal", m.format(s.subtotal_minor));
    if (s.discount_minor > 0) p.row("Discount", `-${m.format(s.discount_minor)}`);
    if (s.tax_minor > 0)
      p.row(
        `${boot.tax.label}${boot.tax.prices_include_tax ? " (included)" : ""}`,
        m.format(s.tax_minor),
      );
    p.bold(true).big(true);
    p.row("TOTAL", m.format(s.total_minor), Math.floor(p.columns / 2));
    p.big(false).bold(false).rule();
    for (const t of s.tenders) {
      p.row(
        `${TENDER[t.kind]}${t.reference ? ` ${t.reference}` : ""}`,
        m.format(t.tendered_minor ?? t.amount_minor),
      );
      if (t.tendered_minor !== undefined && t.tendered_minor > t.amount_minor)
        p.row("Change", m.format(t.tendered_minor - t.amount_minor));
    }
  }
  if (boot.register.receipt_footer) p.rule().align("center").wrap(boot.register.receipt_footer);
  p.align("center").feed(1).barcode(sale.receipt_number);
  if (sale.order_number) p.line(`Order #${sale.order_number}`);
  return p.align("left").cut().bytes();
}

/** A short page to check the printer, and the drawer if asked. */
export function testPageBytes(columns: number, drawer: boolean): Uint8Array {
  const p = new EscPos(columns);
  if (drawer) p.drawer();
  p.align("center").bold(true).line("ShopsYard POS").bold(false).line("Printer test");
  p.align("left").rule().row("Paper width", `${columns} characters`).rule();
  p.align("center").barcode("TEST-123");
  return p.cut().bytes();
}

/** Opens the drawer and nothing else. */
export function drawerBytes(): Uint8Array {
  return new EscPos().drawer().bytes();
}
