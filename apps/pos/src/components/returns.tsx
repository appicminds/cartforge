"use client";

import { useEffect, useState } from "react";
import { Minus, Plus, Search } from "lucide-react";
import type { PosBootstrap, PosOrderLookup, PosTenderKind } from "@cartforge/types";
import { Alert, Button, Dialog, Field, IconButton, Input } from "@cartforge/ui";
import { ApiError } from "@/lib/api";
import type { ReturnRecord } from "@/lib/db";
import type { Money } from "@/lib/money";
import { refundAmount } from "@/lib/returns";
import { useRegister } from "@/lib/use-register";

const TENDER_LABEL: Record<PosTenderKind, string> = {
  cash: "Cash",
  card: "Card",
  wallet: "Wallet / Raast",
};

/**
 * Returns at the till (POS-2): find the sale by its receipt (scan the barcode, or type the
 * receipt or order number), choose what comes back, and give the money back.
 */
export function ReturnDialog({
  open,
  m,
  onClose,
  onDone,
}: {
  open: boolean;
  m: Money;
  onClose: () => void;
  onDone: (r: ReturnRecord) => void;
}) {
  const { register, state } = useRegister();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{
    lookup: PosOrderLookup;
    source: "server" | "device";
  } | null>(null);
  const [picks, setPicks] = useState<{ quantity: number; restock: boolean }[]>([]);
  const [kind, setKind] = useState<PosTenderKind>("cash");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setFound(null);
    setError(null);
    setReason("");
    setReference("");
  }, [open]);

  const look = async () => {
    if (!query.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await register.findSale(query);
      if (!res) {
        setError(
          state.online
            ? "No sale with that receipt or order number."
            : "Offline: only sales made on this register can be found. Try again when online.",
        );
        return;
      }
      setFound(res);
      setPicks(res.lookup.lines.map(() => ({ quantity: 0, restock: true })));
      const first = res.lookup.paid_with[0]?.kind;
      setKind(first && first !== "online" ? first : "cash");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't look that up.");
    } finally {
      setBusy(false);
    }
  };

  const lookup = found?.lookup;
  const amount = lookup
    ? refundAmount(
        lookup,
        picks.map((p) => p.quantity),
      )
    : 0;
  const count = picks.reduce((n, p) => n + p.quantity, 0);
  const methods: PosTenderKind[] = [
    "cash",
    ...(["card", "wallet"] as const).filter((k) => lookup?.paid_with.some((p) => p.kind === k)),
  ];

  const submit = async () => {
    if (!lookup) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await register.recordReturn(lookup, picks, { kind, reference }, reason || undefined));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the return.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      title="Return"
      className="w-[min(40rem,calc(100vw-2rem))]"
      footer={
        lookup ? (
          <>
            <Button variant="secondary" onClick={() => setFound(null)} disabled={busy}>
              Another receipt
            </Button>
            <Button className="h-12" disabled={!count} loading={busy} onClick={() => void submit()}>
              Refund {m.format(amount)}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3">
        {error && <Alert tone="danger" title={error} />}
        {!lookup ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void look();
            }}
          >
            <div className="relative flex-1">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-fg-subtle"
              />
              <Input
                aria-label="Receipt or order number"
                autoFocus
                placeholder="Scan the receipt, or type its number"
                className="h-12 pl-10 text-base"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <Button type="submit" className="h-12" loading={busy}>
              Find
            </Button>
          </form>
        ) : (
          <>
            <p className="text-sm text-fg-muted">
              {lookup.receipt_number
                ? `Receipt ${lookup.receipt_number}`
                : `Order #${lookup.number}`}{" "}
              · {new Date(lookup.placed_at).toLocaleString()} · paid {m.format(lookup.total_minor)}
              {lookup.refunded_minor > 0 && (
                <> · {m.format(lookup.refunded_minor)} already refunded</>
              )}
              {found.source === "device" && <> · from this register (offline)</>}
            </p>
            <ul className="divide-y divide-border" aria-label="Items on the sale">
              {lookup.lines.map((l, i) => {
                const left = l.quantity - l.returned;
                const p = picks[i]!;
                const set = (q: number) =>
                  setPicks((ps) =>
                    ps.map((x, j) =>
                      j === i ? { ...x, quantity: Math.max(0, Math.min(left, q)) } : x,
                    ),
                  );
                const title = l.variant_title
                  ? `${l.product_title} — ${l.variant_title}`
                  : l.product_title;
                return (
                  <li key={i} className="flex flex-wrap items-center gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{title}</p>
                      <p className="text-xs text-fg-muted">
                        {left > 0 ? `${left} of ${l.quantity} can come back` : "Already returned"}
                      </p>
                      {p.quantity > 0 && (
                        <label className="mt-1 flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={p.restock}
                            onChange={(e) =>
                              setPicks((ps) =>
                                ps.map((x, j) =>
                                  j === i ? { ...x, restock: e.target.checked } : x,
                                ),
                              )
                            }
                          />
                          Back on the shelf (untick if damaged)
                        </label>
                      )}
                    </div>
                    <IconButton
                      label={`One less ${title}`}
                      icon={<Minus aria-hidden />}
                      disabled={!p.quantity}
                      onClick={() => set(p.quantity - 1)}
                    />
                    <span
                      className="w-6 text-center tabular-nums"
                      aria-label={`Returning ${title}`}
                    >
                      {p.quantity}
                    </span>
                    <IconButton
                      label={`One more ${title}`}
                      icon={<Plus aria-hidden />}
                      disabled={p.quantity >= left}
                      onClick={() => set(p.quantity + 1)}
                    />
                  </li>
                );
              })}
            </ul>
            <fieldset className="flex flex-wrap gap-2">
              <legend className="mb-1 text-sm">Give the money back as</legend>
              {methods.map((k) => (
                <Button
                  key={k}
                  type="button"
                  variant={kind === k ? "primary" : "secondary"}
                  aria-pressed={kind === k}
                  onClick={() => setKind(k)}
                >
                  {TENDER_LABEL[k]}
                </Button>
              ))}
            </fieldset>
            {kind !== "cash" && (
              <Field
                label={
                  kind === "card"
                    ? "Refund slip from the card machine"
                    : "Transaction ID of the transfer back"
                }
              >
                {({ id }) => (
                  <Input id={id} value={reference} onChange={(e) => setReference(e.target.value)} />
                )}
              </Field>
            )}
            <Field label="Reason" hint="Optional, e.g. wrong size, damaged">
              {({ id, describedBy }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              )}
            </Field>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** Slip for the customer (and the drawer) after a return. */
export function ReturnReceipt({
  ret,
  boot,
  m,
}: {
  ret: ReturnRecord;
  boot: PosBootstrap;
  m: Money;
}) {
  return (
    <div
      className="receipt mx-auto w-[72mm] font-mono text-[11px] leading-snug text-black"
      data-testid="return-receipt"
    >
      <p className="text-center text-sm font-bold">{boot.store.name}</p>
      <p className="text-center">{boot.location.name}</p>
      <p className="text-center font-bold">RETURN</p>
      <hr className="my-1 border-dashed border-black" />
      <p>Receipt {ret.receipt_number}</p>
      {ret.sale_receipt && <p>For sale {ret.sale_receipt}</p>}
      <p>
        {new Date(ret.returned_at).toLocaleString(boot.store.locale)} · {ret.staff_name}
      </p>
      <hr className="my-1 border-dashed border-black" />
      {ret.lines.map((l, i) => (
        <p key={i}>
          {l.quantity} × {l.product_title}
          {!l.restock && " (damaged)"}
        </p>
      ))}
      <hr className="my-1 border-dashed border-black" />
      <p className="flex justify-between text-sm font-bold">
        <span>Refund · {TENDER_LABEL[ret.kind]}</span>
        <span>{m.format(ret.amount_minor)}</span>
      </p>
      {ret.reason && <p>Reason: {ret.reason}</p>}
    </div>
  );
}
