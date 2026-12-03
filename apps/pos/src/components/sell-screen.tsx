"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Banknote,
  CreditCard,
  Gift,
  ImageIcon,
  Mail,
  MessageCircle,
  Lock,
  Minus,
  MonitorSmartphone,
  PauseCircle,
  Plus,
  Printer,
  ReceiptText,
  Search,
  Smartphone,
  Tag,
  Trash2,
  Undo2,
  ClipboardList,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import type { PosCatalogItem, PosPayProvider, PosTenderKind } from "@cartforge/types";
import type { PosTenderRequest } from "@cartforge/validation";
import { Alert, Button, Dialog, Field, IconButton, Input, Tabs, Textarea } from "@cartforge/ui";
import {
  EMPTY_CART,
  addItem,
  itemCount,
  lineTitle,
  percentOf,
  removeLine,
  setCartDiscount,
  setLineDiscount,
  setQuantity,
  priceCart,
  type Cart,
} from "@/lib/cart";
import type { ReturnRecord, SaleRecord } from "@/lib/db";
import { publishDisplay } from "@/lib/display";
import { drawerBytes, receiptBytes } from "@/lib/escpos";
import { DEFAULT_PRINTER, loadPrinter, sendToPrinter, type PrinterSettings } from "@/lib/printer";
import { moneyFor, quickCash, type Money } from "@/lib/money";
import { whatsappLink } from "@/lib/whatsapp";
import type { ShiftReport } from "@/lib/register";
import { useRegister } from "@/lib/use-register";
import { ApproveDialog } from "./approve-dialog";
import { CustomerDialog } from "./customer-dialog";
import { CameraButton, CameraScanDialog } from "./camera-scan";
import { PayByPhone } from "./pay-by-phone";
import { PrinterDialog } from "./printer-dialog";
import { Receipt, printNow } from "./receipt";
import { ReturnDialog, ReturnReceipt } from "./returns";
import { StatusBar } from "./status-bar";
import { StockCountDialog } from "./stock-count";

const MAX_TILES = 60;
const TENDER_LABEL: Record<PosTenderKind, string> = {
  cash: "Cash",
  card: "Card",
  wallet: "Wallet / Raast",
};
const TENDER_ICON: Record<PosTenderKind, ReactNode> = {
  cash: <Banknote aria-hidden />,
  card: <CreditCard aria-hidden />,
  wallet: <Wallet aria-hidden />,
};

const matches = (item: PosCatalogItem, q: string) => {
  const t = q.toLowerCase();
  return (
    item.product_title.toLowerCase().includes(t) ||
    item.variant_title.toLowerCase().includes(t) ||
    item.sku?.toLowerCase() === t ||
    item.barcode === q
  );
};

/** Ringing up sales (docs/POS.md §2). Everything here works offline. */
export function SellScreen() {
  const { register, state } = useRegister();
  const boot = state.device!.bootstrap;
  const staff = state.staff!;
  const m = useMemo(() => moneyFor(boot.store), [boot.store]);
  const [cart, setCart] = useState<Cart>(EMPTY_CART);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [lineIndex, setLineIndex] = useState<number | null>(null);
  const [discounting, setDiscounting] = useState(false);
  const [charging, setCharging] = useState(false);
  const [receipt, setReceipt] = useState<SaleRecord | null>(null);
  const [cashMove, setCashMove] = useState(false);
  const [returning, setReturning] = useState(false);
  const [counting, setCounting] = useState(false);
  const [returned, setReturned] = useState<ReturnRecord | null>(null);
  const [choosingCustomer, setChoosingCustomer] = useState(false);
  const [closing, setClosing] = useState(false);
  const [printing, setPrinting] = useState<ReactNode>(null);
  const [printer, setPrinter] = useState<PrinterSettings>(DEFAULT_PRINTER);
  const [printerOpen, setPrinterOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [hasCamera, setHasCamera] = useState(false);
  useEffect(() => setHasCamera(Boolean(navigator.mediaDevices?.getUserMedia)), []);
  useEffect(() => setPrinter(loadPrinter()), []);
  const search = useRef<HTMLInputElement>(null);
  const priced = priceCart(cart, boot);
  const t = priced.totals;
  const [tab, setTab] = useState("all");
  const [picking, setPicking] = useState<PosCatalogItem[] | null>(null);
  const [approval, setApproval] = useState<{
    what: string;
    then: (managerId: string) => void;
  } | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [showHeld, setShowHeld] = useState(false);
  const [returnApprover, setReturnApprover] = useState<string | null>(null);

  /** Manual discounts (lines + sale), in minor units. */
  const manualOf = (c: Cart) =>
    c.lines.reduce((n, l) => n + l.discount_minor, 0) + c.discount_minor;
  /**
   * Applies a cart change. A bigger manual discount than this person may give alone (none
   * without pos.discount; above the register's limit otherwise) waits for a manager's PIN.
   */
  const changeCart = (next: Cart) => {
    const before = manualOf(cart);
    const after = manualOf(next);
    const subtotal = next.lines.reduce((n, l) => n + l.unit_price_minor * l.quantity, 0);
    const limit = Math.floor((subtotal * boot.register.max_discount_bps) / 10_000);
    const needs = after > before && (!staff.can_discount || after > limit) && !staff.can_approve;
    if (!needs) return setCart(next);
    setApproval({
      what: `A discount of ${m.format(after)}`,
      then: (managerId) => {
        setCart(next);
        void register.recordAudit({
          action: "discount_approved",
          approved_by: managerId,
          amount_minor: after,
        });
      },
    });
  };

  // One tile per product; products with options open a picker.
  const results = useMemo(() => {
    const q = query.trim();
    const list = state.catalog.filter(
      (i) => (!q || matches(i, q)) && (tab === "all" || i.collection_ids.includes(tab)),
    );
    const groups = new Map<string, PosCatalogItem[]>();
    for (const i of list) groups.set(i.product_id, [...(groups.get(i.product_id) ?? []), i]);
    return [...groups.values()].slice(0, MAX_TILES);
  }, [query, state.catalog, tab]);
  const tabs = useMemo(
    () =>
      (boot.collections ?? []).filter((c) =>
        state.catalog.some((i) => i.collection_ids.includes(c.id)),
      ),
    [boot.collections, state.catalog],
  );

  // A barcode scanner types like a keyboard: send stray keystrokes to the search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (document.querySelector("dialog[open]")) return;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return;
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) search.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!printing) return;
    // Let the print area render first.
    const id = requestAnimationFrame(() => {
      printNow();
      setPrinting(null);
    });
    return () => cancelAnimationFrame(id);
  }, [printing]);

  const add = (item: PosCatalogItem) => {
    const next = addItem(cart, item);
    setCart(next);
    const line = next.lines.find((l) => l.variant_id === item.variant_id);
    setNotice(
      line?.short
        ? `${lineTitle(item)}: stock shows none left here. You can still sell it; it's flagged for a manager.`
        : null,
    );
  };

  const onSearchEnter = () => {
    const q = query.trim();
    if (!q) return;
    const exact = state.catalog.find(
      (i) => i.barcode === q || i.sku?.toLowerCase() === q.toLowerCase(),
    );
    // One product left: add it, or pick its option.
    const only = results.length === 1 ? results[0]! : null;
    const pick = exact ?? (only?.length === 1 ? only[0] : undefined);
    if (pick) {
      add(pick);
      setQuery("");
    } else if (only) {
      setPicking(only);
    } else if (!results.length) {
      setNotice(`Nothing matches “${q}”.`);
    }
  };

  /** A code read by the camera: added like a scanner's. */
  const onCameraScan = (code: string) => {
    setScanning(false);
    const hit = state.catalog.find(
      (i) => i.barcode === code || i.sku?.toLowerCase() === code.toLowerCase(),
    );
    if (hit) add(hit);
    else setNotice(`Nothing matches “${code}”.`);
  };

  // The customer screen follows the cart (POS-4). It keeps "Thank you" up while the
  // receipt is open.
  const displayKey = JSON.stringify([cart.lines, t, Boolean(receipt)]);
  useEffect(() => {
    if (receipt) return;
    publishDisplay({
      store: boot.store.name,
      logo_url: boot.store.logo_url,
      currency: boot.store.currency,
      locale: boot.store.locale,
      lines: cart.lines.map((l, i) => ({
        title: l.product_title,
        detail: l.variant_title && l.variant_title !== "Default" ? l.variant_title : "",
        quantity: l.quantity,
        total_minor: l.unit_price_minor * l.quantity - (priced.line_discounts[i] ?? 0),
      })),
      subtotal_minor: t.subtotal_minor,
      discount_minor: t.discount_minor,
      tax_minor: t.tax_minor,
      total_minor: t.total_minor,
      pay: null,
      done: null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayKey, boot.store]);

  /**
   * Prints a receipt: straight to the receipt printer when this device has one (no
   * dialog, and the drawer opens with it), else through the print dialog.
   */
  const printReceipt = (sale: SaleRecord, opts: { gift?: boolean; drawer?: boolean } = {}) => {
    const viaBrowser = () => setPrinting(<Receipt sale={sale} boot={boot} gift={opts.gift} />);
    if (printer.kind === "browser") return viaBrowser();
    sendToPrinter(
      printer,
      receiptBytes(sale, boot, { columns: printer.columns, gift: opts.gift, drawer: opts.drawer }),
    ).catch((err: Error) => {
      setNotice(`${err.message} Use Print to try again, or check Printer settings.`);
    });
  };

  const finished = (sale: SaleRecord) => {
    publishDisplay({
      pay: null,
      done: {
        change_minor: sale.data.tenders.reduce(
          (n, x) => n + ((x.tendered_minor ?? x.amount_minor) - x.amount_minor),
          0,
        ),
      },
    });
    setCharging(false);
    setCart(EMPTY_CART);
    setReceipt(sale);
    setNotice(null);
    // A cash sale opens the drawer (on a receipt printer with a drawer port).
    const kick =
      printer.kind !== "browser" &&
      printer.drawer_on_cash &&
      sale.data.tenders.some((x) => x.kind === "cash");
    if (boot.register.auto_print) printReceipt(sale, { drawer: kick });
    else if (kick)
      sendToPrinter(printer, drawerBytes()).catch((err: Error) =>
        setNotice(`The drawer didn't open: ${err.message}`),
      );
  };

  return (
    <div className="flex h-dvh flex-col">
      <div className="no-print flex min-h-0 flex-1 flex-col">
        <StatusBar
          actions={
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => setReceipt(await register.lastSale())}
              >
                <ReceiptText aria-hidden /> Last receipt
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => window.open("/pos/display", "pos-customer-screen", "popup")}
              >
                <MonitorSmartphone aria-hidden /> Customer screen
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setPrinterOpen(true)}>
                <Printer aria-hidden /> Printer
              </Button>
              {state.held.length > 0 && (
                <Button variant="ghost" size="sm" onClick={() => setShowHeld(true)}>
                  <PauseCircle aria-hidden /> Held ({state.held.length})
                </Button>
              )}
              {
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (staff.can_refund) return setReturning(true);
                    setApproval({
                      what: "A return",
                      then: (managerId) => {
                        setReturnApprover(managerId);
                        setReturning(true);
                      },
                    });
                  }}
                >
                  <Undo2 aria-hidden /> Return
                </Button>
              }
              {staff.can_count && (
                <Button variant="ghost" size="sm" onClick={() => setCounting(true)}>
                  <ClipboardList aria-hidden /> Count stock
                </Button>
              )}
              {staff.can_cash_drawer && (
                <Button variant="ghost" size="sm" onClick={() => setCashMove(true)}>
                  <Banknote aria-hidden /> Cash in/out
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setClosing(true)}
                disabled={cart.lines.length > 0}
              >
                Close shift
              </Button>
              <Button variant="ghost" size="sm" onClick={() => register.lock()}>
                <Lock aria-hidden /> Lock
              </Button>
            </>
          }
        />
        <div className="grid min-h-0 flex-1 grid-rows-[1fr_auto] md:grid-cols-[1fr_24rem] md:grid-rows-1">
          <section
            className="flex min-h-0 flex-col gap-3 overflow-hidden p-3"
            aria-label="Products"
          >
            <div className="flex items-center gap-2">
              <form
                role="search"
                className="relative flex-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  onSearchEnter();
                }}
              >
                <Search
                  aria-hidden
                  className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-fg-subtle"
                />
                <Input
                  ref={search}
                  type="search"
                  autoFocus
                  aria-label="Search or scan"
                  placeholder="Search, or scan a barcode"
                  className="h-12 pl-10 text-base"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </form>
              {hasCamera && <CameraButton onClick={() => setScanning(true)} />}
            </div>
            {tabs.length > 0 && (
              <div
                className="flex gap-1 overflow-x-auto pb-1"
                role="tablist"
                aria-label="Collections"
              >
                {[{ id: "all", title: "All" }, ...tabs].map((c) => (
                  <Button
                    key={c.id}
                    role="tab"
                    aria-selected={tab === c.id}
                    size="sm"
                    variant={tab === c.id ? "primary" : "secondary"}
                    className="shrink-0"
                    onClick={() => setTab(c.id)}
                  >
                    {c.title}
                  </Button>
                ))}
              </div>
            )}
            {notice && (
              <Alert tone="warning" title={notice}>
                <button type="button" className="text-xs underline" onClick={() => setNotice(null)}>
                  Dismiss
                </button>
              </Alert>
            )}
            {state.catalog.length === 0 ? (
              <p className="p-6 text-center text-sm text-fg-muted">
                {state.syncing
                  ? "Downloading products…"
                  : "No products yet. Products that are active and priced appear here."}
              </p>
            ) : (
              <ul
                className="grid min-h-0 grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] content-start gap-2 overflow-y-auto pb-2"
                aria-label="Product tiles"
              >
                {results.map((group) => {
                  const item = group[0]!;
                  const many = group.length > 1;
                  const prices = group.map((g) => g.price_minor);
                  const low = Math.min(...prices);
                  const high = Math.max(...prices);
                  const left = group.some((g) => g.tracked)
                    ? group.reduce((n, g) => n + (g.tracked ? Math.max(g.available ?? 0, 0) : 0), 0)
                    : null;
                  return (
                    <li key={item.product_id}>
                      <button
                        type="button"
                        aria-label={
                          many ? `${item.product_title}, ${group.length} options` : undefined
                        }
                        onClick={() => {
                          if (many) return setPicking(group);
                          add(item);
                          search.current?.focus();
                        }}
                        className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-border bg-surface text-left shadow-control hover:bg-surface-hover active:bg-surface-sunken"
                      >
                        <div className="flex aspect-[4/3] w-full items-center justify-center bg-surface-sunken">
                          {item.image_url ? (
                            <img
                              src={item.image_url}
                              alt=""
                              loading="lazy"
                              className="size-full object-cover"
                            />
                          ) : (
                            <ImageIcon aria-hidden className="size-6 text-fg-subtle" />
                          )}
                        </div>
                        <span className="flex flex-1 flex-col gap-0.5 p-2">
                          <span className="line-clamp-2 text-sm font-medium">
                            {item.product_title}
                          </span>
                          {many ? (
                            <span className="truncate text-xs text-fg-muted">
                              {group.length} options
                            </span>
                          ) : (
                            item.variant_title && (
                              <span className="truncate text-xs text-fg-muted">
                                {item.variant_title}
                              </span>
                            )
                          )}
                          <span className="mt-auto flex items-center justify-between gap-1 pt-1">
                            <span className="text-sm font-semibold tabular-nums">
                              {m.format(low)}
                              {high > low && "+"}
                            </span>
                            {left !== null && (
                              <span
                                className={`text-xs tabular-nums ${left <= 0 ? "text-danger" : "text-fg-muted"}`}
                              >
                                {left} left
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <aside
            className="flex min-h-0 flex-col border-t border-border bg-surface md:border-l md:border-t-0"
            aria-label="Current sale"
          >
            <div className="flex items-center justify-between border-b border-border px-4 py-2">
              <h2 className="font-semibold">Sale</h2>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto max-w-48"
                onClick={() => setChoosingCustomer(true)}
                aria-label={
                  cart.customer
                    ? `Customer: ${cart.customer.name ?? cart.customer.phone ?? cart.customer.email}`
                    : "Add a customer"
                }
              >
                <UserRound aria-hidden />
                <span className="truncate">
                  {cart.customer
                    ? (cart.customer.name ?? cart.customer.phone ?? cart.customer.email)
                    : "Customer"}
                </span>
              </Button>
              {cart.lines.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    await register.hold(cart);
                    setCart(EMPTY_CART);
                  }}
                >
                  <PauseCircle aria-hidden /> Hold
                </Button>
              )}
              {cart.lines.length > 0 && (
                <Button variant="ghost" size="sm" onClick={() => setVoiding(true)}>
                  <X aria-hidden /> Clear
                </Button>
              )}
            </div>
            <ul
              className="min-h-0 flex-1 divide-y divide-border overflow-y-auto"
              aria-label="Sale items"
            >
              {cart.lines.length === 0 && (
                <li className="p-6 text-center text-sm text-fg-muted">
                  Tap a product or scan a barcode.
                </li>
              )}
              {cart.lines.map((l, i) => (
                <li key={`${l.variant_id}-${i}`} className="flex items-center gap-2 px-3 py-2">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => setLineIndex(i)}
                  >
                    <span className="block truncate text-sm font-medium">{lineTitle(l)}</span>
                    <span className="block text-xs text-fg-muted tabular-nums">
                      {m.format(l.unit_price_minor)}
                      {l.discount_minor > 0 && <> · −{m.format(l.discount_minor)}</>}
                      {l.short && <span className="text-warning"> · over stock</span>}
                    </span>
                  </button>
                  <IconButton
                    label={`One less ${lineTitle(l)}`}
                    icon={<Minus aria-hidden />}
                    onClick={() => setCart(setQuantity(cart, i, l.quantity - 1))}
                  />
                  <span
                    className="w-6 text-center text-sm tabular-nums"
                    aria-label={`Quantity of ${lineTitle(l)}`}
                  >
                    {l.quantity}
                  </span>
                  <IconButton
                    label={`One more ${lineTitle(l)}`}
                    icon={<Plus aria-hidden />}
                    onClick={() => setCart(setQuantity(cart, i, l.quantity + 1))}
                  />
                  <span className="w-20 text-right text-sm font-medium tabular-nums">
                    {m.format(l.unit_price_minor * l.quantity - l.discount_minor)}
                  </span>
                </li>
              ))}
            </ul>
            <div className="border-t border-border p-3">
              <dl className="space-y-1 text-sm" aria-label="Totals">
                <div className="flex justify-between">
                  <dt>Subtotal · {itemCount(cart)} items</dt>
                  <dd className="tabular-nums">{m.format(t.subtotal_minor)}</dd>
                </div>
                {priced.applied.map((a) => (
                  <div key={a.id} className="flex justify-between text-success">
                    <dt className="truncate">{a.code ? `Code ${a.code}` : a.title}</dt>
                    <dd className="tabular-nums">−{m.format(a.amount_minor)}</dd>
                  </div>
                ))}
                {t.discount_minor - priced.applied.reduce((n, a) => n + a.amount_minor, 0) > 0 && (
                  <div className="flex justify-between">
                    <dt>Discount</dt>
                    <dd className="tabular-nums">
                      −
                      {m.format(
                        t.discount_minor - priced.applied.reduce((n, a) => n + a.amount_minor, 0),
                      )}
                    </dd>
                  </div>
                )}
                {priced.code_problem && (
                  <p className="text-xs text-warning" role="status">
                    {cart.code}: {priced.code_problem}
                  </p>
                )}
                {t.tax_minor > 0 && (
                  <div className="flex justify-between text-fg-muted">
                    <dt>
                      {boot.tax.label}
                      {boot.tax.prices_include_tax && " (included)"}
                    </dt>
                    <dd className="tabular-nums">{m.format(t.tax_minor)}</dd>
                  </div>
                )}
                <div className="flex justify-between text-lg font-bold">
                  <dt>Total</dt>
                  <dd className="tabular-nums" data-testid="sale-total">
                    {m.format(t.total_minor)}
                  </dd>
                </div>
              </dl>
              <div className="mt-3 flex gap-2">
                <Button
                  variant="secondary"
                  className="h-14"
                  disabled={!cart.lines.length}
                  onClick={() => setDiscounting(true)}
                >
                  <Tag aria-hidden /> Discount
                </Button>
                <Button
                  className="h-14 flex-1 text-lg"
                  disabled={!cart.lines.length}
                  onClick={() => setCharging(true)}
                >
                  Charge {cart.lines.length > 0 && m.format(t.total_minor)}
                </Button>
              </div>
            </div>
          </aside>
        </div>
      </div>

      <LineDialog
        cart={cart}
        index={lineIndex}
        m={m}
        canDiscount
        onChange={changeCart}
        onClose={() => setLineIndex(null)}
      />
      <SaleDiscountDialog
        open={discounting}
        cart={cart}
        m={m}
        canDiscount
        onChange={changeCart}
        onClose={() => setDiscounting(false)}
      />
      <ApproveDialog
        open={Boolean(approval)}
        what={approval?.what ?? ""}
        onClose={() => {
          setApproval(null);
          setReturnApprover(null);
        }}
        onApproved={(manager) => {
          const a = approval;
          setApproval(null);
          a?.then(manager.id);
        }}
      />
      <VoidDialog
        open={voiding}
        onClose={() => setVoiding(false)}
        onVoid={(reason) => {
          void register.recordAudit({
            action: "void_sale",
            reason,
            amount_minor: t.total_minor,
            items: itemCount(cart),
          });
          setCart(EMPTY_CART);
          setVoiding(false);
        }}
      />
      <Dialog open={showHeld} onClose={() => setShowHeld(false)} title="Held sales">
        <ul className="divide-y divide-border" aria-label="Held sales">
          {state.held.map((h) => (
            <li key={h.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {h.label ?? `${h.items} ${h.items === 1 ? "item" : "items"}`}
                </p>
                <p className="text-xs text-fg-muted">
                  {m.format(h.total_minor)} · {new Date(h.held_at).toLocaleTimeString()} ·{" "}
                  {h.staff_name}
                </p>
              </div>
              <Button
                size="sm"
                disabled={cart.lines.length > 0}
                onClick={async () => {
                  const c = await register.resume(h.id);
                  if (c) setCart(c);
                  setShowHeld(false);
                }}
              >
                Resume
              </Button>
            </li>
          ))}
        </ul>
        {cart.lines.length > 0 && (
          <p className="mt-2 text-xs text-fg-muted">Hold or finish the current sale first.</p>
        )}
      </Dialog>
      <VariantPicker
        group={picking}
        m={m}
        onPick={(v) => {
          add(v);
          search.current?.focus();
        }}
        onClose={() => setPicking(null)}
      />
      <CameraScanDialog open={scanning} onClose={() => setScanning(false)} onScan={onCameraScan} />
      <PrinterDialog
        open={printerOpen}
        onClose={() => setPrinterOpen(false)}
        onSaved={setPrinter}
      />
      <ChargeDialog
        open={charging}
        cart={cart}
        m={m}
        onClose={() => setCharging(false)}
        onDone={finished}
      />
      <Dialog
        open={Boolean(receipt)}
        onClose={() => setReceipt(null)}
        title={receipt ? `Receipt ${receipt.receipt_number}` : "Receipt"}
        footer={
          <>
            <Button variant="secondary" onClick={() => receipt && printReceipt(receipt)}>
              <Printer aria-hidden /> Print
            </Button>
            <Button
              variant="secondary"
              onClick={() => receipt && printReceipt(receipt, { gift: true })}
            >
              <Gift aria-hidden /> Gift receipt
            </Button>
            <Button onClick={() => setReceipt(null)}>New sale</Button>
          </>
        }
      >
        {receipt && (
          <div className="flex flex-col gap-3">
            <SendReceipt sale={receipt} />
            <div className="max-h-[45vh] overflow-y-auto rounded-lg bg-white p-2">
              <Receipt sale={receipt} boot={boot} />
            </div>
          </div>
        )}
      </Dialog>
      <CashDialog open={cashMove} m={m} onClose={() => setCashMove(false)} />
      <CustomerDialog
        open={choosingCustomer}
        current={cart.customer ?? null}
        onClose={() => setChoosingCustomer(false)}
        onPick={(customer) => setCart((c) => ({ ...c, customer }))}
      />
      <StockCountDialog
        open={counting}
        onClose={() => setCounting(false)}
        onDone={(n) => {
          setCounting(false);
          setNotice(
            n === 1
              ? "Count saved for 1 item. Stock updates once it syncs."
              : `Count saved for ${n} items. Stock updates once it syncs.`,
          );
        }}
      />
      <ReturnDialog
        open={returning}
        m={m}
        onClose={() => setReturning(false)}
        onDone={(r) => {
          setReturning(false);
          setReturned(r);
          if (returnApprover) {
            void register.recordAudit({
              action: "return_approved",
              approved_by: returnApprover,
              amount_minor: r.amount_minor,
              receipt_number: r.receipt_number,
            });
            setReturnApprover(null);
          }
          if (boot.register.auto_print) setPrinting(<ReturnReceipt ret={r} boot={boot} m={m} />);
        }}
      />
      <Dialog
        open={Boolean(returned)}
        onClose={() => setReturned(null)}
        title={returned ? `Refund ${m.format(returned.amount_minor)} given` : "Return"}
        description="For an exchange, ring up the new items as a normal sale."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() =>
                returned && setPrinting(<ReturnReceipt ret={returned} boot={boot} m={m} />)
              }
            >
              <Printer aria-hidden /> Print
            </Button>
            <Button onClick={() => setReturned(null)}>Done</Button>
          </>
        }
      >
        {returned && (
          <div className="max-h-[60vh] overflow-y-auto rounded-lg bg-white p-2">
            <ReturnReceipt ret={returned} boot={boot} m={m} />
          </div>
        )}
      </Dialog>
      <CloseShiftDialog
        open={closing}
        m={m}
        onClose={() => setClosing(false)}
        onClosed={() => setClosing(false)}
      />
      <div className="print-only">{printing}</div>
    </div>
  );
}

function LineDialog({
  cart,
  index,
  m,
  canDiscount,
  onChange,
  onClose,
}: {
  cart: Cart;
  index: number | null;
  m: Money;
  canDiscount: boolean;
  onChange: (c: Cart) => void;
  onClose: () => void;
}) {
  const line = index === null ? null : cart.lines[index];
  const [qty, setQty] = useState("");
  const [disc, setDisc] = useState("");
  const [mode, setMode] = useState<"amount" | "percent">("percent");
  useEffect(() => {
    if (!line) return;
    setQty(String(line.quantity));
    setDisc("");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when another line opens
  }, [index]);
  if (!line || index === null) return null;
  const apply = () => {
    let next = setQuantity(cart, index, Math.max(1, Number(qty) || 1));
    if (disc.trim()) {
      const l = next.lines[index]!;
      const amount =
        mode === "percent"
          ? percentOf(l.unit_price_minor * l.quantity, Number(disc) || 0)
          : (m.parse(disc) ?? 0);
      next = setLineDiscount(next, index, amount);
    }
    onChange(next);
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={lineTitle(line)}
      description={`${m.format(line.unit_price_minor)} each`}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              onChange(removeLine(cart, index));
              onClose();
            }}
          >
            <Trash2 aria-hidden /> Remove
          </Button>
          <Button onClick={apply}>Done</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Quantity">
          {({ id }) => (
            <Input
              id={id}
              inputMode="numeric"
              className="h-12 text-lg"
              value={qty}
              onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))}
            />
          )}
        </Field>
        {canDiscount && (
          <DiscountInput
            mode={mode}
            setMode={setMode}
            value={disc}
            setValue={setDisc}
            current={line.discount_minor}
            m={m}
          />
        )}
      </div>
    </Dialog>
  );
}

function DiscountInput({
  mode,
  setMode,
  value,
  setValue,
  current,
  m,
}: {
  mode: "amount" | "percent";
  setMode: (m: "amount" | "percent") => void;
  value: string;
  setValue: (v: string) => void;
  current: number;
  m: Money;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Tabs<"amount" | "percent">
        label="Discount type"
        value={mode}
        onChange={setMode}
        items={[
          { value: "percent", label: "Percent" },
          { value: "amount", label: `Amount (${m.currency})` },
        ]}
      />
      <Field
        label="Discount"
        hint={current > 0 ? `Now ${m.format(current)}. Enter 0 to remove it.` : undefined}
      >
        {({ id, describedBy }) => (
          <Input
            id={id}
            aria-describedby={describedBy}
            inputMode="decimal"
            className="h-12 text-lg"
            placeholder={mode === "percent" ? "e.g. 10" : "e.g. 50"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        )}
      </Field>
    </div>
  );
}

function SaleDiscountDialog({
  open,
  cart,
  m,
  canDiscount,
  onChange,
  onClose,
}: {
  open: boolean;
  cart: Cart;
  m: Money;
  canDiscount: boolean;
  onChange: (c: Cart) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"amount" | "percent">("percent");
  const [value, setValue] = useState("");
  const [code, setCode] = useState("");
  useEffect(() => {
    if (!open) return;
    setValue("");
    setCode(cart.code ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when the dialog opens
  }, [open]);
  const base = cart.lines.reduce(
    (n, l) => n + l.unit_price_minor * l.quantity - l.discount_minor,
    0,
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Discount"
      footer={
        <Button
          onClick={() => {
            let next: Cart = { ...cart, code: code.trim() };
            if (canDiscount && value.trim()) {
              const amount =
                mode === "percent" ? percentOf(base, Number(value) || 0) : (m.parse(value) ?? 0);
              next = setCartDiscount(next, amount);
            }
            onChange(next);
            onClose();
          }}
        >
          Apply
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Discount code" hint="A code from your store's discounts, e.g. EID10">
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              autoCapitalize="characters"
              className="h-12 text-base uppercase"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          )}
        </Field>
        {canDiscount && (
          <DiscountInput
            mode={mode}
            setMode={setMode}
            value={value}
            setValue={setValue}
            current={cart.discount_minor}
            m={m}
          />
        )}
      </div>
    </Dialog>
  );
}

/**
 * Digital receipts (POS-2): WhatsApp opens the chat with the receipt link ready to send;
 * email and text are sent by the server once the sale has synced (queued while offline).
 */
function SendReceipt({ sale }: { sale: SaleRecord }) {
  const { register, state } = useRegister();
  const boot = state.device!.bootstrap;
  const [to, setTo] = useState(sale.contact?.phone ?? sale.contact?.email ?? "");
  const [done, setDone] = useState<string | null>(null);
  const isEmail = to.includes("@");
  const link = register.receiptLink(sale);
  const m = moneyFor(boot.store);
  const text = `Thank you for shopping at ${boot.store.name}! Receipt ${sale.receipt_number}, total ${m.format(sale.data.total_minor)}.${link ? ` ${link}` : ""}`;
  const country = (boot.location.address as { country?: string } | null)?.country ?? null;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <p className="text-sm font-medium">Send the receipt</p>
      <div className="flex flex-wrap gap-2">
        <Input
          aria-label="Phone or email for the receipt"
          placeholder="Phone or email"
          className="min-w-40 flex-1"
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            setDone(null);
          }}
        />
        <Button
          variant="secondary"
          onClick={() => {
            window.open(
              whatsappLink(isEmail ? null : to || null, text, country),
              "_blank",
              "noopener",
            );
            setDone("WhatsApp opened with the receipt.");
          }}
        >
          <MessageCircle aria-hidden /> WhatsApp
        </Button>
        <Button
          variant="secondary"
          disabled={!to.trim()}
          onClick={async () => {
            await register.sendReceipt(sale, isEmail ? "email" : "sms", to);
            setDone(
              state.online
                ? `Sending the receipt to ${to.trim()}.`
                : `Will be ${isEmail ? "emailed" : "texted"} to ${to.trim()} when back online.`,
            );
          }}
        >
          {isEmail ? <Mail aria-hidden /> : <Smartphone aria-hidden />} {isEmail ? "Email" : "Text"}
        </Button>
      </div>
      {done && (
        <p className="text-xs text-success" role="status">
          {done}
        </p>
      )}
      {!link && (
        <p className="text-xs text-fg-muted">
          Your store has no web address yet, so the receipt is sent as text without a link.
        </p>
      )}
    </div>
  );
}

/** Clearing a sale that has items: a reason, kept for managers. */
function VoidDialog({
  open,
  onClose,
  onVoid,
}: {
  open: boolean;
  onClose: () => void;
  onVoid: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (open) setReason("");
  }, [open]);
  const reasons = ["Customer changed their mind", "Wrong items scanned", "Customer couldn't pay"];
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Void this sale?"
      description="Its items are cleared. Managers can see voided sales in the admin."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep the sale
          </Button>
          <Button
            variant="destructive"
            disabled={!reason.trim()}
            onClick={() => onVoid(reason.trim())}
          >
            Void sale
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {reasons.map((r) => (
            <Button
              key={r}
              size="sm"
              variant={reason === r ? "primary" : "secondary"}
              onClick={() => setReason(r)}
            >
              {r}
            </Button>
          ))}
        </div>
        <Field label="Reason">
          {({ id }) => (
            <Input
              id={id}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

/** Choosing a size, colour… for a product with options. */
function VariantPicker({
  group,
  m,
  onPick,
  onClose,
}: {
  group: PosCatalogItem[] | null;
  m: Money;
  onPick: (item: PosCatalogItem) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(group)} onClose={onClose} title={group?.[0]?.product_title ?? ""}>
      <ul className="grid grid-cols-2 gap-2" aria-label="Options">
        {group?.map((v) => (
          <li key={v.variant_id}>
            <Button
              variant="secondary"
              className="h-auto min-h-14 w-full flex-col items-start gap-0.5 py-2 text-left"
              onClick={() => {
                onPick(v);
                onClose();
              }}
            >
              <span className="font-medium">
                {v.option_values.map((o) => o.value).join(" / ") || v.variant_title || "Default"}
              </span>
              <span className="text-xs text-fg-muted tabular-nums">
                {m.format(v.price_minor)}
                {v.tracked && ` · ${v.available ?? 0} left`}
              </span>
            </Button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/** Taking payment: one tender, or several (split), until nothing is left to pay. */
function ChargeDialog({
  open,
  cart,
  m,
  onClose,
  onDone,
}: {
  open: boolean;
  cart: Cart;
  m: Money;
  onClose: () => void;
  onDone: (sale: SaleRecord) => void;
}) {
  const { register, state } = useRegister();
  const boot = state.device!.bootstrap;
  const total = priceCart(cart, boot).totals.total_minor;
  const [tenders, setTenders] = useState<PosTenderRequest[]>([]);
  const [kind, setKind] = useState<PosTenderKind | null>(null);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** The sale's id, decided now so a pay-by-phone QR can name it (POS-4). */
  const [saleId, setSaleId] = useState(() => crypto.randomUUID());
  const [qr, setQr] = useState<{ provider: PosPayProvider; name: string; amount: number } | null>(
    null,
  );
  const paid = tenders.reduce((n, x) => n + x.amount_minor, 0);
  const due = total - paid;
  const online = state.online;
  const phonePay = boot.register.pay_by_phone ?? [];

  useEffect(() => {
    if (!open) return;
    setTenders([]);
    setKind(null);
    setError(null);
    setQr(null);
    setSaleId(crypto.randomUUID());
  }, [open]);

  const choose = (k: PosTenderKind) => {
    setKind(k);
    setAmount(k === "cash" ? "" : m.input(due));
    setReference("");
    setError(null);
  };

  const addTender = (given?: number) => {
    if (!kind) return;
    const value = given ?? m.parse(amount);
    if (value === null || Number.isNaN(value) || value <= 0) return setError("Enter an amount.");
    if (kind !== "cash" && value > due) return setError(`Only ${m.format(due)} is left to pay.`);
    if (kind === "wallet" && !reference.trim())
      return setError("Enter the transaction ID from the customer's app.");
    const t: PosTenderRequest =
      kind === "cash"
        ? { kind, amount_minor: Math.min(value, due), tendered_minor: value }
        : { kind, amount_minor: value, ...(reference.trim() && { reference: reference.trim() }) };
    setTenders((ts) => [...ts, t]);
    setKind(null);
    setError(null);
  };

  const complete = async (all = tenders) => {
    setSaving(true);
    try {
      onDone(await register.recordSale(cart, all, saleId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the sale.");
    } finally {
      setSaving(false);
    }
  };

  const w = boot.register.wallet_details;
  const change = tenders.reduce(
    (n, x) => n + ((x.tendered_minor ?? x.amount_minor) - x.amount_minor),
    0,
  );

  return (
    <Dialog
      open={open}
      onClose={() => !saving && onClose()}
      title={`Charge ${m.format(total)}`}
      className="w-[min(36rem,calc(100vw-2rem))]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Back to sale
          </Button>
          <Button
            className="h-12 text-base"
            disabled={due !== 0 || !tenders.length}
            loading={saving}
            onClick={() => void complete()}
          >
            Complete sale
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="rounded-xl bg-surface-sunken p-4 text-center">
          <p className="text-sm text-fg-muted">{due > 0 ? "Left to pay" : "Paid in full"}</p>
          <p className="text-3xl font-bold tabular-nums" data-testid="amount-due">
            {m.format(due > 0 ? due : total)}
          </p>
          {change > 0 && (
            <p className="mt-1 text-lg font-semibold text-success" data-testid="change-due">
              Change {m.format(change)}
            </p>
          )}
        </div>
        {tenders.length > 0 && (
          <ul className="divide-y divide-border text-sm" aria-label="Payments">
            {tenders.map((x, i) => (
              <li key={i} className="flex items-center gap-2 py-1.5">
                {TENDER_ICON[x.kind]}
                <span className="flex-1">
                  {TENDER_LABEL[x.kind]}
                  {x.reference && <span className="text-fg-muted"> · {x.reference}</span>}
                  {x.tendered_minor !== undefined && x.tendered_minor > x.amount_minor && (
                    <span className="text-fg-muted"> · given {m.format(x.tendered_minor)}</span>
                  )}
                </span>
                <span className="tabular-nums">{m.format(x.amount_minor)}</span>
                <IconButton
                  label="Remove payment"
                  icon={<X aria-hidden />}
                  onClick={() => setTenders((ts) => ts.filter((_, j) => j !== i))}
                />
              </li>
            ))}
          </ul>
        )}
        {error && <Alert tone="danger" title={error} />}
        {due > 0 && !kind && (
          <div className="grid grid-cols-3 gap-2" aria-label="Payment methods">
            {boot.register.tenders.map((k) => (
              <Button
                key={k}
                variant="secondary"
                className="h-16 flex-col gap-1"
                onClick={() => choose(k)}
              >
                {TENDER_ICON[k]}
                {TENDER_LABEL[k]}
              </Button>
            ))}
          </div>
        )}
        {due > 0 && kind === "cash" && (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Cash handed over</p>
            <div className="grid grid-cols-2 gap-2">
              {quickCash(due, m.currency).map((v) => (
                <Button
                  key={v}
                  variant="secondary"
                  className="h-12 text-base tabular-nums"
                  onClick={() => addTender(v)}
                >
                  {v === due ? `Exact ${m.format(v)}` : m.format(v)}
                </Button>
              ))}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                addTender();
              }}
            >
              <Input
                aria-label="Other amount"
                inputMode="decimal"
                placeholder="Other amount"
                className="h-12 text-base"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <Button type="submit" className="h-12">
                Add
              </Button>
            </form>
          </div>
        )}
        {due > 0 && kind === "wallet" && qr && (
          <PayByPhone
            saleClientId={saleId}
            provider={qr.provider}
            name={qr.name}
            amountMinor={qr.amount}
            m={m}
            onCancel={() => setQr(null)}
            onPaid={(intent) => {
              const t: PosTenderRequest = {
                kind: "wallet",
                amount_minor: intent.amount_minor,
                ...(intent.charge_id && { reference: intent.charge_id }),
                pay_intent_id: intent.id,
              };
              const all = [...tenders, t];
              setTenders(all);
              setQr(null);
              setKind(null);
              // Paid in full by the wallet: the sale completes by itself.
              if (all.reduce((n, x) => n + x.amount_minor, 0) === total) void complete(all);
            }}
          />
        )}
        {due > 0 && (kind === "card" || (kind === "wallet" && !qr)) && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              addTender();
            }}
          >
            {kind === "wallet" && phonePay.length > 0 && (
              <div className="flex flex-col gap-2" aria-label="Pay by phone">
                <p className="text-sm font-medium">
                  Customer pays by scanning a QR (confirmed automatically)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {phonePay.map((p) => (
                    <Button
                      key={p.provider}
                      type="button"
                      className="h-12"
                      disabled={!online}
                      onClick={() => {
                        const value = m.parse(amount);
                        const amt = value && value > 0 && value <= due ? value : due;
                        setError(null);
                        setQr({ provider: p.provider, name: p.name, amount: amt });
                      }}
                    >
                      <Smartphone aria-hidden /> {p.name} QR
                    </Button>
                  ))}
                </div>
                {!online && (
                  <p className="text-xs text-fg-muted">
                    QR payments need a connection. Take it by hand below.
                  </p>
                )}
              </div>
            )}
            {kind === "wallet" && (
              <div
                className="rounded-lg border border-border p-3 text-sm"
                data-testid="wallet-details"
              >
                <p className="mb-1 font-medium">
                  Ask the customer to send {m.format(Number(m.parse(amount)) || due)} to:
                </p>
                {w.account_title && <p>Account: {w.account_title}</p>}
                {w.jazzcash && (
                  <p>
                    JazzCash: <span className="font-mono">{w.jazzcash}</span>
                  </p>
                )}
                {w.easypaisa && (
                  <p>
                    Easypaisa: <span className="font-mono">{w.easypaisa}</span>
                  </p>
                )}
                {w.raast_id && (
                  <p>
                    Raast ID: <span className="font-mono">{w.raast_id}</span>
                  </p>
                )}
                {w.iban && (
                  <p>
                    IBAN: <span className="font-mono">{w.iban}</span>
                  </p>
                )}
                {!w.jazzcash && !w.easypaisa && !w.raast_id && !w.iban && (
                  <p className="text-fg-muted">
                    Add your wallet details to this register in the admin.
                  </p>
                )}
                <p className="mt-1 text-fg-muted">
                  Confirm it arrived in your wallet app before continuing.
                </p>
              </div>
            )}
            {kind === "card" && (
              <p className="flex items-center gap-2 text-sm text-fg-muted">
                <Smartphone aria-hidden className="size-4" /> Charge the amount on your card
                machine, then record it here.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Field label="Amount">
                {({ id }) => (
                  <Input
                    id={id}
                    inputMode="decimal"
                    className="h-12 text-base"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                )}
              </Field>
              <Field label={kind === "card" ? "Slip or last 4 digits" : "Transaction ID"}>
                {({ id }) => (
                  <Input
                    id={id}
                    className="h-12 text-base"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                )}
              </Field>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setKind(null)}>
                Other method
              </Button>
              <Button type="submit" className="h-12 flex-1 text-base">
                {kind === "card" ? "Card approved" : "Payment received"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}

function CashDialog({ open, m, onClose }: { open: boolean; m: Money; onClose: () => void }) {
  const { register } = useRegister();
  const [kind, setKind] = useState<"cash_out" | "cash_in">("cash_out");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setAmount("");
    setReason("");
    setError(null);
  }, [open]);
  const save = async () => {
    const v = m.parse(amount);
    if (!v || Number.isNaN(v) || v <= 0) return setError("Enter an amount.");
    if (!reason.trim()) return setError("Say what it's for.");
    await register.cashMovement(kind, v, reason.trim());
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Cash in or out"
      footer={<Button onClick={() => void save()}>Save</Button>}
    >
      <div className="flex flex-col gap-3">
        <Tabs<"cash_out" | "cash_in">
          label="Direction"
          value={kind}
          onChange={setKind}
          items={[
            { value: "cash_out", label: "Take cash out" },
            { value: "cash_in", label: "Put cash in" },
          ]}
        />
        {error && <Alert tone="danger" title={error} />}
        <Field label={`Amount (${m.currency})`}>
          {({ id }) => (
            <Input
              id={id}
              inputMode="decimal"
              className="h-12 text-base"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        <Field label="Reason" hint="e.g. bank deposit, milk, change top-up">
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

function CloseShiftDialog({
  open,
  m,
  onClose,
  onClosed,
}: {
  open: boolean;
  m: Money;
  onClose: () => void;
  onClosed: () => void;
}) {
  const { register } = useRegister();
  const [preview, setPreview] = useState<ShiftReport | null>(null);
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setCounted("");
    setNote("");
    void register.shiftReport().then(setPreview);
  }, [open, register]);
  const countedMinor = counted.trim() ? m.parse(counted) : null;
  const diff =
    preview && countedMinor !== null && !Number.isNaN(countedMinor)
      ? countedMinor - preview.expected_cash_minor
      : null;
  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      title="Close shift"
      description="Count the cash in the drawer."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            disabled={diff === null}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              await register.closeShift(countedMinor!, note.trim() || undefined);
              setBusy(false);
              onClosed();
            }}
          >
            Close shift
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {preview && (
          <p className="text-sm text-fg-muted">
            {preview.sales_count} sales · expected in the drawer{" "}
            <strong className="text-fg">{m.format(preview.expected_cash_minor)}</strong>
          </p>
        )}
        <Field label={`Cash counted (${m.currency})`}>
          {({ id }) => (
            <Input
              id={id}
              inputMode="decimal"
              autoFocus
              className="h-12 text-lg"
              value={counted}
              onChange={(e) => setCounted(e.target.value)}
            />
          )}
        </Field>
        {diff !== null && diff !== 0 && (
          <Alert
            tone="warning"
            title={diff > 0 ? `${m.format(diff)} over` : `${m.format(-diff)} short`}
          >
            Add a note if you know why.
          </Alert>
        )}
        <Field label="Note">
          {({ id }) => (
            <Textarea
              id={id}
              className="min-h-14"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}
