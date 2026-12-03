import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import type { Prisma, PosPayIntent as PosPayIntentRow } from "@cartforge/database";
import {
  PAYMENT_ERROR_CODES,
  POS_PAY_BY_PHONE_PROVIDERS,
  providerInfo,
  type PaymentRedirect,
  type PosPayIntent,
  type PosPayProvider,
  type PosPayStatus,
} from "@cartforge/types";
import { formatMoney, type PosPayIntentCreate } from "@cartforge/validation";
import { generateToken, safeEqual, sha256 } from "../../auth/tokens";
import { AppException } from "../../common/app-exception";
import { PrismaService } from "../../prisma/prisma.service";
import { PaymentAccountsService } from "./accounts.service";
import { ProviderError, SignatureError, type ProviderMessage } from "./provider";
import { ONLINE_PROVIDERS } from "./registry";

/** How long a QR stays payable. */
const PAY_WINDOW_MS = 30 * 60_000;
/** Easypaisa's last step isn't signed: ask it directly, at most this often per QR. */
const INQUIRE_EVERY_MS = 10_000;

export interface PosPayDevice {
  store_id: string;
  register_id: string;
  device_id: string;
}

const notFound = () => AppException.notFound("Payment");
const isPayProvider = (p: string): p is PosPayProvider =>
  (POS_PAY_BY_PHONE_PROVIDERS as readonly string[]).includes(p);

/**
 * Pay by phone at the register (POS-4). The register asks for a QR; the customer scans it,
 * pays on the store's own JazzCash/Easypaisa page, and the provider's verified answer
 * (signed return, IPN, or a status inquiry) marks it paid. The register watches the QR and
 * completes the sale by itself; the sale's sync checks the payment really happened.
 */
@Injectable()
export class PosPayService {
  private readonly logger = new Logger(PosPayService.name);
  private readonly inquired = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: PaymentAccountsService,
  ) {}

  /** Wallets this store can take by QR at the register (connected, turned on, PKR). */
  async available(storeId: string, currency: string): Promise<PosPayProvider[]> {
    const enabled = await this.accounts.enabled(storeId, currency);
    return enabled.map((e) => e.key).filter(isPayProvider);
  }

  view(row: PosPayIntentRow, payUrl: string | null = null): PosPayIntent {
    return {
      id: row.id,
      provider: row.provider as PosPayProvider,
      amount_minor: Number(row.amount_minor),
      currency: row.currency,
      status: row.status as PosPayStatus,
      pay_url: payUrl,
      charge_id: row.charge_id,
      failure_reason: row.failure_reason,
      expires_at: row.expires_at.toISOString(),
      paid_at: row.paid_at?.toISOString() ?? null,
    };
  }

  async create(device: PosPayDevice, input: PosPayIntentCreate): Promise<PosPayIntent> {
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: device.store_id },
      select: { currency: true },
    });
    const register = await this.prisma.posRegister.findUniqueOrThrow({
      where: { id: device.register_id },
      select: { tenders: true },
    });
    const ok =
      register.tenders.includes("wallet") &&
      (await this.available(device.store_id, store.currency)).includes(input.provider);
    const ctx = ok ? await this.accounts.context(device.store_id, input.provider) : null;
    if (!ctx)
      throw new AppException(
        PAYMENT_ERROR_CODES.PAYMENT_NOT_CONFIGURED,
        `${providerInfo(input.provider)?.name ?? input.provider} isn't turned on for this store. Take the wallet payment by hand.`,
        HttpStatus.CONFLICT,
      );
    // A new QR for the same sale replaces the old one.
    await this.prisma.posPayIntent.updateMany({
      where: {
        store_id: device.store_id,
        sale_client_id: input.sale_client_id,
        status: { in: ["pending", "failed"] },
      },
      data: { status: "canceled" },
    });
    const key = generateToken(18);
    const row = await this.prisma.posPayIntent.create({
      data: {
        store_id: device.store_id,
        register_id: device.register_id,
        device_id: device.device_id,
        sale_client_id: input.sale_client_id,
        provider: input.provider,
        mode: ctx.mode,
        amount_minor: BigInt(input.amount_minor),
        currency: store.currency,
        key_hash: sha256(key),
        expires_at: new Date(Date.now() + PAY_WINDOW_MS),
      },
    });
    return this.view(row, this.accounts.apiUrl(`/pos/pay/${row.id}?k=${key}`));
  }

  private async own(device: PosPayDevice, id: string) {
    const row = await this.prisma.posPayIntent.findFirst({
      where: { id, store_id: device.store_id, device_id: device.device_id },
    });
    if (!row) throw notFound();
    return row;
  }

  /** The register checks on its QR every couple of seconds. */
  async poll(device: PosPayDevice, id: string): Promise<PosPayIntent> {
    let row = await this.own(device, id);
    if (row.provider === "easypaisa" && row.status === "pending" && row.references.length)
      row = await this.inquire(row);
    return this.view(row);
  }

  async cancel(device: PosPayDevice, id: string): Promise<PosPayIntent> {
    const row = await this.own(device, id);
    if (row.status === "paid") return this.view(row);
    const updated = await this.prisma.posPayIntent.update({
      where: { id: row.id },
      data: { status: "canceled" },
    });
    return this.view(updated);
  }

  private async inquire(row: PosPayIntentRow): Promise<PosPayIntentRow> {
    const last = this.inquired.get(row.id) ?? 0;
    if (Date.now() - last < INQUIRE_EVERY_MS) return row;
    this.inquired.set(row.id, Date.now());
    const ctx = await this.accounts.context(row.store_id, "easypaisa");
    if (!ctx) return row;
    try {
      const r = await ONLINE_PROVIDERS.easypaisa.handleReturn(ctx, {
        orderRefNumber: row.references[row.references.length - 1]!,
      });
      if (r.kind === "message") return (await this.apply(row, r.message)) ?? row;
    } catch (err) {
      this.logger.warn(`easypaisa inquiry for ${row.id}: ${(err as Error).message}`);
    }
    return row;
  }

  /** Apply a verified provider message to the QR it belongs to. */
  private async apply(
    row: PosPayIntentRow,
    m: ProviderMessage,
  ): Promise<PosPayIntentRow | undefined> {
    if (row.message_ids.includes(m.external_id) || row.status === "paid") return row;
    const data: Prisma.PosPayIntentUpdateInput = { message_ids: { push: m.external_id } };
    if (m.outcome === "paid") {
      const wrongAmount =
        (m.amount_minor !== undefined && m.amount_minor !== Number(row.amount_minor)) ||
        (m.currency !== undefined && m.currency !== row.currency);
      if (wrongAmount) {
        data.status = "failed";
        data.failure_reason = `Paid ${m.amount_minor ?? "?"} ${m.currency ?? ""}, expected ${row.amount_minor} ${row.currency}.`;
      } else {
        // Money that arrives after the cashier gave up still counts: it's the customer's.
        data.status = "paid";
        data.paid_at = new Date();
        data.charge_id = m.charge_id ?? m.reference;
        data.failure_reason = null;
      }
    } else if (m.outcome === "failed" || m.outcome === "canceled") {
      if (row.status === "pending") data.status = "failed";
      data.failure_reason = (m.reason ?? "The payment didn't go through.").slice(0, 500);
    }
    return this.prisma.posPayIntent.update({ where: { id: row.id }, data });
  }

  /**
   * A provider message (IPN) that may be about a register QR rather than an online order.
   * Returns false when it isn't one of ours.
   */
  async applyMessage(storeId: string, provider: string, m: ProviderMessage): Promise<boolean> {
    if (!m.reference || !isPayProvider(provider)) return false;
    const row = await this.prisma.posPayIntent.findFirst({
      where: { store_id: storeId, provider, references: { has: m.reference } },
    });
    if (!row) return false;
    await this.apply(row, m);
    return true;
  }

  // ───────────── The customer's phone ─────────────

  private async byKey(id: string, key: string | undefined) {
    const row = await this.prisma.posPayIntent.findUnique({ where: { id } });
    if (!row || !key || key.length > 100 || !safeEqual(row.key_hash, sha256(key))) return null;
    return row;
  }

  /** The page the QR opens: starts a fresh attempt at the provider each time. */
  async page(id: string, key: string | undefined): Promise<string> {
    const row = await this.byKey(id, key);
    if (!row || !isPayProvider(row.provider))
      return this.html("Payment not found", "<p>Ask the cashier for a new QR code.</p>");
    const provider = row.provider;
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: row.store_id },
      select: { name: true, locale: true },
    });
    const amount = formatMoney(Number(row.amount_minor), row.currency, store.locale);
    const name = providerInfo(row.provider)?.name ?? row.provider;
    if (row.status === "paid") return this.done(row, store.name, amount);
    if (row.status === "canceled" || row.expires_at.getTime() < Date.now())
      return this.html(
        "This code has expired",
        `<p>Ask the cashier at ${esc(store.name)} for a new QR code.</p>`,
      );
    const ctx = await this.accounts.context(row.store_id, provider);
    if (!ctx) return this.html("Not available", "<p>Pay the cashier another way.</p>");
    const returnUrl = this.accounts.apiUrl(`/pos/pay/${row.id}/return`);
    try {
      const session = await ONLINE_PROVIDERS[provider].createSession(ctx, {
        payment_id: row.id,
        order_id: row.sale_client_id,
        order_number: row.id.slice(0, 8),
        amount_minor: Number(row.amount_minor),
        currency: row.currency,
        email: null,
        phone: null,
        description: `${store.name} purchase`,
        return_url: returnUrl,
        cancel_url: returnUrl,
        webhook_url: this.accounts.webhookUrl(row.store_id, row.provider),
      });
      await this.prisma.posPayIntent.update({
        where: { id: row.id },
        data: { references: { push: session.reference } },
      });
      return this.html(
        `Pay ${amount}`,
        `<p class="muted">${esc(store.name)}</p>
${this.form(session.redirect, `Pay ${amount} with ${name}`)}
<p class="muted">You'll pay on ${esc(name)}'s own page. The cashier sees it as soon as it's paid.</p>`,
        true,
      );
    } catch (err) {
      if (!(err instanceof ProviderError)) this.logger.error(`pay page: ${(err as Error).message}`);
      return this.html(
        "Couldn't start the payment",
        `<p>${esc(name)} didn't respond. Try again, or pay the cashier another way.</p>`,
      );
    }
  }

  /** The provider sent the customer back here (signed fields, or a next step). */
  async returned(id: string, params: Record<string, string>): Promise<string> {
    const row = await this.prisma.posPayIntent.findUnique({ where: { id } });
    if (!row || !isPayProvider(row.provider)) return this.html("Payment not found", "");
    const ctx = await this.accounts.context(row.store_id, row.provider);
    if (!ctx) return this.html("Payment not found", "");
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: row.store_id },
      select: { name: true, locale: true },
    });
    const amount = formatMoney(Number(row.amount_minor), row.currency, store.locale);
    try {
      const r = await ONLINE_PROVIDERS[row.provider].handleReturn(ctx, params);
      if (r.kind === "redirect")
        return this.html("One more step", this.form(r.redirect, "Continue"), true);
      if (!row.references.includes(r.message.reference)) return this.html("Payment not found", "");
      const after = (await this.apply(row, r.message)) ?? row;
      if (after.status === "paid") return this.done(after, store.name, amount);
      if (r.message.outcome === "pending")
        return this.html(
          "Payment is being confirmed",
          "<p>Show this to the cashier. Their screen updates as soon as it's confirmed.</p>",
        );
      return this.html(
        "Payment didn't go through",
        `<p>${esc(after.failure_reason ?? "Nothing was taken.")}</p><p>Scan the cashier's code again to retry, or pay another way.</p>`,
      );
    } catch (err) {
      if (err instanceof SignatureError) {
        this.logger.warn(`pos pay return ${row.provider}: ${err.message}`);
        return this.html("We couldn't verify this payment", "<p>Ask the cashier to check.</p>");
      }
      if (err instanceof ProviderError)
        return this.html("Payment didn't go through", `<p>${esc(err.message)}</p>`);
      throw err;
    }
  }

  private done(row: PosPayIntentRow, store: string, amount: string) {
    return this.html(
      "Paid",
      `<p class="big">✓ ${esc(amount)} paid to ${esc(store)}</p>
<p>Transaction ${esc(row.charge_id ?? "")}</p><p class="muted">You can close this page.</p>`,
    );
  }

  private form(r: PaymentRedirect, label: string) {
    const inputs = Object.entries(r.fields)
      .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
      .join("");
    return `<form id="go" method="${r.method === "GET" ? "get" : "post"}" action="${esc(r.url)}">${inputs}<button type="submit" autofocus>${esc(label)}</button></form>`;
  }

  private html(title: string, body: string, autoSubmit = false) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;padding:32px 16px;background:#f6f7f9;color:#111}
main{max-width:420px;margin:0 auto;background:#fff;border-radius:16px;padding:24px;box-shadow:0 1px 3px #0002;text-align:center}
h1{font-size:22px;margin:0 0 8px}.muted{color:#555;font-size:14px}.big{font-size:20px;font-weight:600}
button{width:100%;padding:14px;border:0;border-radius:12px;background:#111;color:#fff;font-size:17px;font-weight:600;margin:16px 0}</style>
</head><body><main><h1>${esc(title)}</h1>${body}</main>${
      autoSubmit
        ? `<script>setTimeout(function(){var f=document.getElementById("go");if(f)f.submit()},400)</script>`
        : ""
    }</body></html>`;
  }
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
