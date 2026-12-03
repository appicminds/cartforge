import type {
  PosBootstrap,
  PosCatalog,
  PosCatalogItem,
  PosCustomer,
  PosOrderLookup,
  PosPairResult,
  PosStaffAccess,
  PosSyncResult,
  PosPayIntent,
  PosPayProvider,
} from "@cartforge/types";
import type {
  PosSyncEventInput as PosSyncEvent,
  PosTenderRequest as PosTenderInput,
  PosCustomerRequest,
  PosAuditRequest,
} from "@cartforge/validation";
import { lookupFromSale, refundAmount } from "./returns";
import { APP_VERSION, ApiError, OfflineError, deviceFetch, reportPending } from "./api";
import { type Cart, itemCount, priceCart } from "./cart";
import {
  type HeldRecord,
  type CashMoveRecord,
  type CustomerRef,
  type ReturnRecord,
  type DeviceRecord,
  type OutboxRecord,
  type SaleRecord,
  type ShiftRecord,
  db,
  getDevice,
  getShift,
  nextReceiptNumber,
  persistStorage,
  wipe,
} from "./db";

/**
 * The register's engine (docs/POS.md §4). Selling only ever touches the device's own
 * database; a background loop sends the outbox and fetches catalog changes whenever
 * there is a connection. Screens read `state` through useRegister().
 */

export type RegisterStatus = "loading" | "unpaired" | "revoked" | "ready";

export interface RegisterState {
  status: RegisterStatus;
  device: DeviceRecord | null;
  shift: ShiftRecord | null;
  catalog: PosCatalogItem[];
  /** Signed in at the register (forgotten when the app is closed or locked). */
  staff: PosStaffAccess | null;
  pending: number;
  online: boolean;
  syncing: boolean;
  last_sync: string | null;
  sync_error: string | null;
  /** The report of the shift just closed, until someone taps Done. */
  report: ShiftReport | null;
  /** Sales put aside on this device. */
  held: HeldRecord[];
  /**
   * The admin asked for a refresh (POS-3): products and settings are reloaded at once;
   * the app itself restarts when staff tap the prompt (never in the middle of a sale).
   */
  restart_needed: boolean;
}

export interface ShiftReport {
  shift: ShiftRecord;
  closed_at: string;
  sales_count: number;
  gross_minor: number;
  by_tender: Record<PosTenderInput["kind"], number>;
  change_given_minor: number;
  /** Money handed back for returns, by method. */
  refunds: Record<PosTenderInput["kind"], number>;
  returns_count: number;
  cash_in_minor: number;
  cash_out_minor: number;
  expected_cash_minor: number;
  counted_cash_minor: number;
  difference_minor: number;
}

const SYNC_EVERY_MS = 15_000;
const BOOTSTRAP_EVERY_MS = 5 * 60_000;
const BATCH = 50;

export { APP_VERSION } from "./api";

const uuid = () => crypto.randomUUID();
/** 24 random characters (URL-safe) for a receipt link. */
const randomKey = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
const nowIso = () => new Date().toISOString();

type Listener = () => void;

export class Register {
  state: RegisterState = {
    status: "loading",
    device: null,
    shift: null,
    catalog: [],
    staff: null,
    pending: 0,
    online: typeof navigator === "undefined" ? true : navigator.onLine,
    syncing: false,
    last_sync: null,
    sync_error: null,
    report: null,
    held: [],
    restart_needed: false,
  };
  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private running: Promise<void> | null = null;

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getState = () => this.state;

  private set(patch: Partial<RegisterState>) {
    this.state = { ...this.state, ...patch };
    if (patch.pending !== undefined) reportPending(patch.pending);
    for (const l of this.listeners) l();
  }

  // ───────────── Start-up and pairing ─────────────

  async start() {
    void persistStorage();
    const device = await getDevice();
    const d = await db();
    this.set({
      status: device ? "ready" : "unpaired",
      device,
      shift: await getShift(),
      catalog: device ? await d.getAll("catalog") : [],
      pending: await d.count("outbox"),
      held: device ? await this.heldSales() : [],
    });
    window.addEventListener("online", this.onOnline);
    window.addEventListener("offline", this.onOffline);
    this.timer = setInterval(() => void this.sync(), SYNC_EVERY_MS);
    if (device) void this.sync();
  }

  stop() {
    window.removeEventListener("online", this.onOnline);
    window.removeEventListener("offline", this.onOffline);
    if (this.timer) clearInterval(this.timer);
  }

  private onOnline = () => {
    this.set({ online: true });
    void this.sync();
  };
  private onOffline = () => this.set({ online: false });

  async pair(code: string, label?: string) {
    const res = await deviceFetch<PosPairResult>("/pair", {
      method: "POST",
      body: { code, ...(label && { label }), app_version: APP_VERSION },
    });
    await wipe();
    const device: DeviceRecord = {
      key: "device",
      token: res.token,
      bootstrap: res.bootstrap,
      paired_at: nowIso(),
      bootstrap_at: nowIso(),
      catalog_since: null,
    };
    await (await db()).put("device", device);
    this.set({ status: "ready", device, shift: null, catalog: [], pending: 0, staff: null });
    await this.sync();
  }

  /** After a revoke: forget this device so it can be paired again. */
  async forget() {
    await wipe();
    this.set({
      status: "unpaired",
      device: null,
      shift: null,
      catalog: [],
      pending: 0,
      staff: null,
    });
  }

  // ───────────── Staff ─────────────

  signIn(staff: PosStaffAccess) {
    this.set({ staff });
  }
  lock() {
    this.set({ staff: null });
  }

  dismissReport() {
    this.set({ report: null });
  }

  // ───────────── Shifts and cash ─────────────

  async openShift(openingFloatMinor: number) {
    const staff = this.requireStaff();
    const shift: ShiftRecord = {
      key: "shift",
      client_id: uuid(),
      staff_id: staff.id,
      opened_at: nowIso(),
      opening_float_minor: openingFloatMinor,
    };
    const d = await db();
    const tx = d.transaction(["meta", "outbox"], "readwrite");
    await tx.objectStore("meta").put(shift);
    await tx.objectStore("outbox").add(
      this.outboxRow({
        type: "shift_open",
        data: {
          client_id: shift.client_id,
          staff_id: staff.id,
          opened_at: shift.opened_at,
          opening_float_minor: openingFloatMinor,
        },
      }),
    );
    await tx.done;
    this.set({ shift });
    await this.afterWrite();
  }

  async cashMovement(kind: "cash_in" | "cash_out", amountMinor: number, reason: string) {
    const staff = this.requireStaff();
    const shift = this.requireShift();
    const move: CashMoveRecord = {
      client_id: uuid(),
      shift_client_id: shift.client_id,
      kind,
      amount_minor: amountMinor,
      reason,
      occurred_at: nowIso(),
    };
    const d = await db();
    const tx = d.transaction(["cash", "outbox"], "readwrite");
    await tx.objectStore("cash").put(move);
    await tx.objectStore("outbox").add(
      this.outboxRow({
        type: "cash_movement",
        data: {
          client_id: move.client_id,
          shift_client_id: shift.client_id,
          staff_id: staff.id,
          kind,
          amount_minor: amountMinor,
          reason,
          occurred_at: move.occurred_at,
        },
      }),
    );
    await tx.done;
    await this.afterWrite();
  }

  /** Totals for the open shift so far (also the closing report). */
  async shiftReport(countedCashMinor = 0): Promise<ShiftReport> {
    const shift = this.requireShift();
    const d = await db();
    const sales = await d.getAllFromIndex("sales", "shift", shift.client_id);
    const cash = await d.getAllFromIndex("cash", "shift", shift.client_id);
    const returns = await d.getAllFromIndex("returns", "shift", shift.client_id);
    const refunds = { cash: 0, card: 0, wallet: 0 };
    for (const r of returns) refunds[r.kind] += r.amount_minor;
    const by_tender = { cash: 0, card: 0, wallet: 0 };
    let change = 0;
    for (const s of sales)
      for (const t of s.data.tenders) {
        by_tender[t.kind] += t.amount_minor;
        if (t.tendered_minor !== undefined) change += t.tendered_minor - t.amount_minor;
      }
    const sum = (k: CashMoveRecord["kind"]) =>
      cash.filter((c) => c.kind === k).reduce((n, c) => n + c.amount_minor, 0);
    const expected =
      shift.opening_float_minor + by_tender.cash - refunds.cash + sum("cash_in") - sum("cash_out");
    return {
      shift,
      closed_at: nowIso(),
      sales_count: sales.length,
      gross_minor: sales.reduce((n, s) => n + s.data.total_minor, 0),
      by_tender,
      change_given_minor: change,
      refunds,
      returns_count: returns.length,
      cash_in_minor: sum("cash_in"),
      cash_out_minor: sum("cash_out"),
      expected_cash_minor: expected,
      counted_cash_minor: countedCashMinor,
      difference_minor: countedCashMinor - expected,
    };
  }

  async closeShift(countedCashMinor: number, note?: string): Promise<ShiftReport> {
    const staff = this.requireStaff();
    const report = await this.shiftReport(countedCashMinor);
    const d = await db();
    const tx = d.transaction(["meta", "outbox"], "readwrite");
    await tx.objectStore("meta").delete("shift");
    await tx.objectStore("outbox").add(
      this.outboxRow({
        type: "shift_close",
        data: {
          client_id: report.shift.client_id,
          staff_id: staff.id,
          closed_at: report.closed_at,
          counted_cash_minor: countedCashMinor,
          ...(note && { note }),
        },
      }),
    );
    await tx.done;
    this.set({ shift: null, report });
    await this.afterWrite();
    return report;
  }

  // ───────────── Selling ─────────────

  // ───────────── Pay by phone (POS-4) ─────────────

  /** A QR for the customer to pay this sale with JazzCash/Easypaisa (online only). */
  async createPayIntent(
    saleClientId: string,
    provider: PosPayProvider,
    amountMinor: number,
  ): Promise<PosPayIntent> {
    return deviceFetch<PosPayIntent>("/pay-intents", {
      method: "POST",
      token: this.state.device!.token,
      body: { sale_client_id: saleClientId, provider, amount_minor: amountMinor },
    });
  }

  async payIntent(id: string): Promise<PosPayIntent> {
    return deviceFetch<PosPayIntent>(`/pay-intents/${id}`, {
      token: this.state.device!.token,
      timeoutMs: 10_000,
    });
  }

  async cancelPayIntent(id: string): Promise<PosPayIntent | null> {
    return deviceFetch<PosPayIntent>(`/pay-intents/${id}/cancel`, {
      method: "POST",
      token: this.state.device!.token,
    }).catch(() => null);
  }

  /** `clientId`: the sale's id when it was decided earlier (a pay-by-phone QR names it). */
  async recordSale(
    cart: Cart,
    tenders: PosTenderInput[],
    clientId: string = uuid(),
  ): Promise<SaleRecord> {
    const staff = this.requireStaff();
    const shift = this.requireShift();
    const device = this.state.device!;
    const priced = priceCart(cart, device.bootstrap);
    const t = priced.totals;
    const paid = tenders.reduce((n, x) => n + x.amount_minor, 0);
    if (paid !== t.total_minor) throw new Error("The payments don't add up to the total.");
    const receipt = await nextReceiptNumber(device.bootstrap.device.receipt_prefix);
    const client_id = clientId;
    const sold_at = nowIso();
    const receipt_key = randomKey();
    const data: SaleRecord["data"] = {
      client_id,
      shift_client_id: shift.client_id,
      staff_id: staff.id,
      receipt_number: receipt,
      sold_at,
      lines: cart.lines.map((l, i) => ({
        variant_id: l.variant_id,
        product_title: l.product_title,
        variant_title: l.variant_title,
        ...(l.sku && { sku: l.sku }),
        quantity: l.quantity,
        unit_price_minor: l.unit_price_minor,
        discount_minor: priced.line_discounts[i]!,
      })),
      cart_discount_minor: priced.order_discount_minor,
      applied_discounts: priced.applied.map((a) => ({ id: a.id, amount_minor: a.amount_minor })),
      receipt_key,
      subtotal_minor: t.subtotal_minor,
      discount_minor: t.discount_minor,
      tax_minor: t.tax_minor,
      total_minor: t.total_minor,
      tenders,
      ...(cart.note.trim() && { note: cart.note.trim() }),
      ...(cart.customer?.id
        ? { customer_id: cart.customer.id }
        : cart.customer
          ? {
              customer_new: {
                ...(cart.customer.name && { first_name: cart.customer.name }),
                ...(cart.customer.phone && { phone: cart.customer.phone }),
                ...(cart.customer.email && { email: cart.customer.email }),
              },
            }
          : {}),
    };
    const sale: SaleRecord = {
      client_id,
      shift_client_id: shift.client_id,
      receipt_number: receipt,
      sold_at,
      staff_name: staff.name,
      customer: cart.customer
        ? (cart.customer.name ?? cart.customer.phone ?? cart.customer.email)
        : null,
      contact: cart.customer
        ? { phone: cart.customer.phone, email: cart.customer.email }
        : undefined,
      receipt_key,
      data,
      order_number: null,
    };
    // Saved before the receipt prints: once this commits, the sale can't be lost.
    const d = await db();
    const tx = d.transaction(["sales", "outbox", "catalog"], "readwrite");
    await tx.objectStore("sales").put(sale);
    await tx.objectStore("outbox").add(this.outboxRow({ type: "sale", data }));
    const catalog = tx.objectStore("catalog");
    const touched = new Map<string, PosCatalogItem>();
    for (const l of cart.lines) {
      const item = touched.get(l.variant_id) ?? (await catalog.get(l.variant_id));
      if (item?.tracked) {
        const next = { ...item, available: (item.available ?? 0) - l.quantity };
        touched.set(l.variant_id, next);
        await catalog.put(next);
      }
    }
    await tx.done;
    this.set({
      catalog: this.state.catalog.map((c) => touched.get(c.variant_id) ?? c),
    });
    await this.afterWrite();
    return sale;
  }

  // ───────────── Customers (POS-2) ─────────────

  /** Online only: the customer list lives on the server. */
  async searchCustomers(q: string): Promise<PosCustomer[]> {
    return deviceFetch<PosCustomer[]>(`/customers?q=${encodeURIComponent(q)}`, {
      token: this.state.device!.token,
    });
  }

  /**
   * Adds a customer: on the server when online, otherwise kept with the sale and created
   * when it syncs (found again by the same phone or email, never duplicated).
   */
  async addCustomer(input: PosCustomerRequest): Promise<CustomerRef> {
    try {
      const c = await deviceFetch<PosCustomer>("/customers", {
        method: "POST",
        token: this.state.device!.token,
        body: input,
        timeoutMs: 8000,
      });
      return { id: c.id, name: c.name, phone: c.phone, email: c.email };
    } catch (err) {
      if (!(err instanceof OfflineError)) throw err;
      const name = [input.first_name, input.last_name].filter(Boolean).join(" ") || null;
      return { name, phone: input.phone || null, email: input.email || null };
    }
  }

  // ───────────── Returns (POS-2) ─────────────

  /**
   * A past sale by receipt or order number: from the server when online (any register,
   * online orders too), otherwise this device's own sales.
   */
  async findSale(
    receipt: string,
  ): Promise<{ lookup: PosOrderLookup; source: "server" | "device" } | null> {
    const q = receipt.trim();
    const d = await db();
    const local = await d.getFromIndex("sales", "receipt", q.toUpperCase());
    const unsentFor = async (refs: string[]) => {
      const pending = new Set((await d.getAll("outbox")).map((r) => r.event.data.client_id));
      const all = (
        await Promise.all(refs.map((ref) => d.getAllFromIndex("returns", "order", ref)))
      ).flat();
      return all.filter((r) => pending.has(r.client_id));
    };
    try {
      const lookup = await deviceFetch<PosOrderLookup>(`/orders?receipt=${encodeURIComponent(q)}`, {
        token: this.state.device!.token,
        timeoutMs: 8000,
      });
      // Returns made here that haven't reached the server yet still count.
      const unsent = await unsentFor([
        lookup.order_id,
        ...(lookup.client_id ? [lookup.client_id] : []),
      ]);
      for (const r of unsent) {
        lookup.refunded_minor += r.amount_minor;
        for (const l of r.lines) {
          let left = l.quantity;
          for (const line of lookup.lines) {
            if (left === 0) break;
            if ((l.variant_id ?? l.product_title) !== (line.variant_id ?? line.product_title))
              continue;
            const n = Math.min(left, line.quantity - line.returned);
            line.returned += n;
            left -= n;
          }
        }
      }
      return { lookup, source: "server" };
    } catch (err) {
      const fallback =
        err instanceof OfflineError || (err instanceof ApiError && err.status === 404);
      if (!fallback) throw err;
      if (!local) return null;
      const returns = await d.getAllFromIndex("returns", "order", local.client_id);
      return {
        lookup: lookupFromSale(local, this.state.device!.bootstrap, returns),
        source: "device",
      };
    }
  }

  async recordReturn(
    lookup: PosOrderLookup,
    picks: { quantity: number; restock: boolean }[],
    refund: { kind: PosTenderInput["kind"]; reference?: string },
    reason?: string,
  ): Promise<ReturnRecord> {
    const staff = this.requireStaff();
    const shift = this.requireShift();
    const device = this.state.device!;
    const amount = refundAmount(
      lookup,
      picks.map((p) => p.quantity),
    );
    const lines = lookup.lines.flatMap((l, i) =>
      (picks[i]?.quantity ?? 0) > 0
        ? [
            {
              variant_id: l.variant_id,
              product_title: l.product_title,
              quantity: picks[i]!.quantity,
              restock: picks[i]!.restock,
            },
          ]
        : [],
    );
    if (!lines.length) throw new Error("Choose what's coming back.");
    const receipt = await nextReceiptNumber(device.bootstrap.device.receipt_prefix);
    const order_ref = lookup.client_id ?? lookup.order_id;
    const rec: ReturnRecord = {
      client_id: uuid(),
      shift_client_id: shift.client_id,
      order_ref,
      receipt_number: receipt,
      sale_receipt: lookup.receipt_number ?? (lookup.number ? `#${lookup.number}` : null),
      returned_at: nowIso(),
      staff_name: staff.name,
      kind: refund.kind,
      amount_minor: amount,
      lines,
      reason: reason?.trim() || null,
    };
    const d = await db();
    const tx = d.transaction(["returns", "outbox", "catalog"], "readwrite");
    await tx.objectStore("returns").put(rec);
    await tx.objectStore("outbox").add(
      this.outboxRow({
        type: "return",
        data: {
          client_id: rec.client_id,
          shift_client_id: shift.client_id,
          staff_id: staff.id,
          ...(lookup.client_id
            ? { order_client_id: lookup.client_id }
            : { order_id: lookup.order_id }),
          receipt_number: receipt,
          returned_at: rec.returned_at,
          lines,
          refund: {
            kind: refund.kind,
            amount_minor: amount,
            ...(refund.reference?.trim() && { reference: refund.reference.trim() }),
          },
          ...(rec.reason && { reason: rec.reason }),
        },
      }),
    );
    const catalog = tx.objectStore("catalog");
    const touched = new Map<string, PosCatalogItem>();
    for (const l of lines) {
      if (!l.restock || !l.variant_id) continue;
      const item = touched.get(l.variant_id) ?? (await catalog.get(l.variant_id));
      if (item?.tracked) {
        const next = { ...item, available: (item.available ?? 0) + l.quantity };
        touched.set(l.variant_id, next);
        await catalog.put(next);
      }
    }
    await tx.done;
    this.set({ catalog: this.state.catalog.map((c) => touched.get(c.variant_id) ?? c) });
    await this.afterWrite();
    return rec;
  }

  // ───────────── Held sales, voids, approvals (POS-2) ─────────────

  /** Puts the sale aside (this device only) to serve someone else. */
  async hold(cart: Cart, label?: string): Promise<void> {
    const staff = this.requireStaff();
    const id = uuid();
    const row: HeldRecord = {
      key: `held:${id}`,
      id,
      held_at: nowIso(),
      staff_name: staff.name,
      cart,
      items: itemCount(cart),
      total_minor: priceCart(cart, this.state.device!.bootstrap).totals.total_minor,
      label: label?.trim() || cart.customer?.name || cart.customer?.phone || null,
    };
    await (await db()).put("meta", row);
    this.set({ held: await this.heldSales() });
  }

  async heldSales(): Promise<HeldRecord[]> {
    const d = await db();
    const rows = await d.getAll("meta", IDBKeyRange.bound("held:", "held:\uffff"));
    return (rows as HeldRecord[]).sort((a, b) => a.held_at.localeCompare(b.held_at));
  }

  /** Takes a held sale back (and off the held list). */
  async resume(id: string): Promise<Cart | null> {
    const d = await db();
    const row = (await d.get("meta", `held:${id}`)) as HeldRecord | undefined;
    if (!row) return null;
    await d.delete("meta", `held:${id}`);
    this.set({ held: await this.heldSales() });
    return row.cart as Cart;
  }

  /** A void or a manager's approval, sent to the store's audit log. */
  async recordAudit(a: Omit<PosAuditRequest, "client_id" | "staff_id" | "occurred_at">) {
    const staff = this.requireStaff();
    await (
      await db()
    ).add(
      "outbox",
      this.outboxRow({
        type: "audit",
        data: { ...a, client_id: uuid(), staff_id: staff.id, occurred_at: nowIso() },
      }),
    );
    await this.afterWrite();
  }

  // ───────────── Stock counts (POS-3) ─────────────

  /**
   * Saves a shelf count for this shop. The server sets stock to it (keeping anything sold
   * after the count); the register shows the counted figures straight away.
   */
  async recordCount(lines: { variant_id: string; counted: number }[], note?: string) {
    const staff = this.requireStaff();
    if (!staff.can_count) throw new Error("You can't count stock.");
    const d = await db();
    const tx = d.transaction(["outbox", "catalog"], "readwrite");
    await tx.objectStore("outbox").add(
      this.outboxRow({
        type: "stock_count",
        data: {
          client_id: uuid(),
          staff_id: staff.id,
          counted_at: nowIso(),
          lines,
          ...(note && { note }),
        },
      }),
    );
    for (const l of lines) {
      const item = await tx.objectStore("catalog").get(l.variant_id);
      if (item && item.available !== null)
        await tx.objectStore("catalog").put({ ...item, available: l.counted });
    }
    await tx.done;
    this.set({ catalog: await d.getAll("catalog") });
    await this.afterWrite();
  }

  // ───────────── Receipts (POS-2) ─────────────

  /** The sale's public receipt link, or null when the store has no web address yet. */
  receiptLink(sale: SaleRecord): string | null {
    const t = this.state.device?.bootstrap.store.receipt_url;
    if (!t || !sale.receipt_key) return null;
    return t.replace("__ID__", sale.client_id).replace("__KEY__", sale.receipt_key);
  }

  /** Email or text the receipt: sent by the server once the sale has synced. */
  async sendReceipt(sale: SaleRecord, channel: "email" | "sms", to: string) {
    const link = this.receiptLink(sale);
    await (
      await db()
    ).add(
      "outbox",
      this.outboxRow({
        type: "receipt_send",
        data: {
          client_id: uuid(),
          order_client_id: sale.client_id,
          channel,
          to: to.trim(),
          ...(link && { link }),
        },
      }),
    );
    await this.afterWrite();
  }

  async lastSale(): Promise<SaleRecord | null> {
    const d = await db();
    const cursor = await d.transaction("sales").store.index("sold_at").openCursor(null, "prev");
    return cursor?.value ?? null;
  }

  // ───────────── Sync ─────────────

  /** Sends the outbox and pulls changes. Safe to call any time; runs one at a time. */
  sync(): Promise<void> {
    if (this.state.status !== "ready" || !this.state.device) return Promise.resolve();
    this.running ??= this.syncOnce().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async syncOnce() {
    this.set({ syncing: true });
    try {
      await this.push();
      await this.pull();
      // A sync that started just before the connection dropped mustn't claim "online".
      this.set({ online: navigator.onLine, last_sync: nowIso(), sync_error: null });
    } catch (err) {
      if (err instanceof OfflineError) this.set({ online: false });
      else if (err instanceof ApiError && err.unauthorized) this.set({ status: "revoked" });
      else this.set({ sync_error: err instanceof Error ? err.message : String(err) });
    } finally {
      this.set({ syncing: false, pending: await (await db()).count("outbox") });
    }
  }

  private async push() {
    const d = await db();
    for (;;) {
      const rows = await d.getAll("outbox", undefined, BATCH);
      if (!rows.length) return;
      let res: PosSyncResult;
      try {
        res = await deviceFetch<PosSyncResult>("/sync", {
          method: "POST",
          token: this.state.device!.token,
          body: { events: rows.map((r) => r.event) },
        });
      } catch (err) {
        // The batch itself was refused: find the bad event by sending them one by one,
        // so one broken event never blocks the sales behind it.
        if (err instanceof ApiError && err.status === 422 && rows.length > 1) {
          for (const row of rows) await this.pushOne(row);
          continue;
        }
        if (err instanceof ApiError && err.status === 422) {
          await this.park(rows[0]!, err.message);
          continue;
        }
        throw err;
      }
      // Nothing went through (e.g. a return waiting for its sale): try again next sync.
      if ((await this.confirm(rows, res)) === 0) return;
    }
  }

  private async pushOne(row: OutboxRecord) {
    try {
      const res = await deviceFetch<PosSyncResult>("/sync", {
        method: "POST",
        token: this.state.device!.token,
        body: { events: [row.event] },
      });
      await this.confirm([row], res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) await this.park(row, err.message);
      else throw err;
    }
  }

  /** Drops confirmed events from the outbox and notes each sale's order number. */
  private async confirm(rows: OutboxRecord[], res: PosSyncResult): Promise<number> {
    const d = await db();
    const tx = d.transaction(["outbox", "sales"], "readwrite");
    for (const [i, r] of res.results.entries()) {
      const row = rows[i]!;
      if (r.status === "rejected") {
        await tx
          .objectStore("outbox")
          .put({ ...row, attempts: row.attempts + 1, last_error: r.error ?? "Rejected" });
        continue;
      }
      await tx.objectStore("outbox").delete(row.seq!);
      if (r.type === "sale" && r.order_number) {
        const sale = await tx.objectStore("sales").get(r.client_id);
        if (sale) await tx.objectStore("sales").put({ ...sale, order_number: r.order_number });
      }
    }
    await tx.done;
    this.set({ pending: await d.count("outbox") });
    return res.results.filter((r) => r.status !== "rejected").length;
  }

  /**
   * An event the server can never accept (malformed). It stays on the device, out of the
   * queue, and the error shows on the register so someone can report it.
   */
  private async park(row: OutboxRecord, error: string) {
    const d = await db();
    await d.delete("outbox", row.seq!);
    await d.put("meta", { key: `failed:${row.client_id}`, value: row.attempts + 1 });
    console.error("POS event refused by the server", row.event, error);
    this.set({ sync_error: `A ${row.event.type.replace("_", " ")} couldn't be sent: ${error}` });
  }

  private async pull() {
    const device = this.state.device!;
    const d = await db();
    if (Date.now() - Date.parse(device.bootstrap_at) > BOOTSTRAP_EVERY_MS) {
      const bootstrap = await deviceFetch<PosBootstrap>("/bootstrap", { token: device.token });
      const next = { ...device, bootstrap, bootstrap_at: nowIso() };
      await d.put("device", next);
      this.set({ device: next });
      // Someone signed in whose PIN was removed or role changed: sign them out.
      const staff = this.state.staff;
      if (staff && !bootstrap.staff.some((s) => s.id === staff.id)) this.set({ staff: null });
    }
    const current = this.state.device!;
    const since = current.catalog_since;
    await this.pullCatalog(current, since);
  }

  /** Reloads settings and the whole catalog, then tells the server it's done (POS-3). */
  private async refreshAll() {
    const device = this.state.device!;
    const d = await db();
    const bootstrap = await deviceFetch<PosBootstrap>("/bootstrap", { token: device.token });
    const next = { ...device, bootstrap, bootstrap_at: nowIso(), catalog_since: null };
    await d.put("device", next);
    this.set({ device: next });
    const staff = this.state.staff;
    if (staff && !bootstrap.staff.some((s) => s.id === staff.id)) this.set({ staff: null });
    await this.pullCatalog(next, null);
    await deviceFetch<void>("/refreshed", { method: "POST", token: device.token });
    // A new app version may be waiting: fetch it now, use it at the next restart.
    void navigator.serviceWorker?.getRegistration("/pos").then((r) => r?.update());
    this.set({ restart_needed: true });
  }

  /** Staff tapped "Restart now": reload the app (its data stays on the device). */
  restart() {
    window.location.reload();
  }

  private async pullCatalog(current: DeviceRecord, since: string | null) {
    const d = await db();
    const cat = await deviceFetch<PosCatalog>(
      `/catalog${since ? `?since=${encodeURIComponent(since)}` : ""}`,
      { token: current.token, timeoutMs: 60_000 },
    );
    // Sales not yet on the server aren't in its stock figures: keep them subtracted.
    const unsent = await this.unsentQuantities();
    const tx = d.transaction(["catalog", "device"], "readwrite");
    const store = tx.objectStore("catalog");
    if (cat.full) await store.clear();
    for (const id of cat.removed) await store.delete(id);
    for (const item of cat.items) {
      const held = unsent.get(item.variant_id) ?? 0;
      await store.put(
        item.available === null || !held ? item : { ...item, available: item.available - held },
      );
    }
    const updated = { ...current, catalog_since: cat.server_time };
    await tx.objectStore("device").put(updated);
    await tx.done;
    if (cat.full || cat.items.length || cat.removed.length) {
      this.set({ catalog: await d.getAll("catalog"), device: updated });
    } else {
      this.set({ device: updated });
    }
    if (cat.refresh_requested && since !== null) await this.refreshAll();
  }

  private async unsentQuantities(): Promise<Map<string, number>> {
    const rows = await (await db()).getAll("outbox");
    const m = new Map<string, number>();
    for (const r of rows)
      if (r.event.type === "sale")
        for (const l of r.event.data.lines)
          m.set(l.variant_id, (m.get(l.variant_id) ?? 0) + l.quantity);
    return m;
  }

  // ───────────── Helpers ─────────────

  private outboxRow(event: PosSyncEvent): OutboxRecord {
    // A shift's open and close share its id, so the row key includes the type.
    return {
      client_id: `${event.type}:${event.data.client_id}`,
      event,
      created_at: nowIso(),
      attempts: 0,
      last_error: null,
    };
  }

  private async afterWrite() {
    this.set({ pending: await (await db()).count("outbox") });
    void this.sync();
  }

  private requireStaff() {
    if (!this.state.staff) throw new Error("Sign in first.");
    return this.state.staff;
  }
  private requireShift() {
    if (!this.state.shift) throw new Error("Open a shift first.");
    return this.state.shift;
  }
}
