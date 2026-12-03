"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { PosPayIntent, PosPayProvider } from "@cartforge/types";
import { Alert, Button } from "@cartforge/ui";
import { publishDisplay } from "@/lib/display";
import type { Money } from "@/lib/money";
import { useRegister } from "@/lib/use-register";
import { QrCode } from "./qr-code";

const POLL_MS = 2000;

/**
 * Pay by phone (POS-4): shows a QR for the customer to pay with JazzCash or Easypaisa on
 * their own phone, and waits for the wallet to confirm it. Nobody types a reference.
 */
export function PayByPhone({
  saleClientId,
  provider,
  name,
  amountMinor,
  m,
  onPaid,
  onCancel,
}: {
  saleClientId: string;
  provider: PosPayProvider;
  name: string;
  amountMinor: number;
  m: Money;
  onPaid: (intent: PosPayIntent) => void;
  onCancel: () => void;
}) {
  const { register } = useRegister();
  const [intent, setIntent] = useState<PosPayIntent | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const settled = useRef(false);
  const idRef = useRef<string | null>(null);
  const paidRef = useRef(onPaid);
  paidRef.current = onPaid;

  // Make the QR, then watch it until it's paid (or the cashier gives up).
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      if (stop || !idRef.current) return;
      try {
        const now = await register.payIntent(idRef.current);
        if (stop) return;
        setIntent(now);
        setError(null);
        if (now.status === "paid") {
          settled.current = true;
          paidRef.current(now);
          return;
        }
      } catch {
        if (!stop) setError("Can't reach the server. Still waiting…");
      }
      timer = setTimeout(() => void poll(), POLL_MS);
    };
    register
      .createPayIntent(saleClientId, provider, amountMinor)
      .then((created) => {
        if (stop) {
          void register.cancelPayIntent(created.id);
          return;
        }
        idRef.current = created.id;
        setIntent(created);
        setUrl(created.pay_url);
        timer = setTimeout(() => void poll(), POLL_MS);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Couldn't make the QR code."),
      );
    return () => {
      stop = true;
      clearTimeout(timer);
      if (idRef.current && !settled.current) void register.cancelPayIntent(idRef.current);
    };
  }, [register, saleClientId, provider, amountMinor]);

  // Mirror it on the customer's screen.
  useEffect(() => {
    if (!url) return;
    publishDisplay({
      pay: { url, provider: name, amount_minor: amountMinor, status: intent?.status ?? "pending" },
    });
  }, [url, name, amountMinor, intent?.status]);
  useEffect(() => () => publishDisplay({ pay: null }), []);

  const paid = intent?.status === "paid";
  return (
    <div className="flex flex-col items-center gap-3 text-center" data-testid="pay-by-phone">
      <p className="font-medium">
        Scan to pay {m.format(amountMinor)} with {name}
      </p>
      {url ? (
        <QrCode value={url} label={`QR code to pay with ${name}`} />
      ) : (
        <div className="grid size-56 place-items-center rounded-lg bg-surface-sunken">
          {!error && <Loader2 aria-hidden className="size-8 animate-spin text-fg-muted" />}
        </div>
      )}
      <p role="status" className="flex items-center gap-2 text-sm" data-testid="pay-status">
        {paid ? (
          <>
            <CheckCircle2 aria-hidden className="size-4 text-success" /> Paid · {intent.charge_id}
          </>
        ) : intent?.status === "failed" ? (
          <span className="text-danger">
            {intent.failure_reason ?? "The payment didn't go through."} The customer can scan again.
          </span>
        ) : url ? (
          <>
            <Loader2 aria-hidden className="size-4 animate-spin" /> Waiting for the customer to pay…
          </>
        ) : (
          "Making the QR code…"
        )}
      </p>
      {error && <Alert tone="warning" title={error} />}
      {!paid && (
        <Button type="button" variant="ghost" onClick={onCancel}>
          Take the wallet payment by hand
        </Button>
      )}
    </div>
  );
}
