"use client";

import { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { HEADERS, type OrderDetail } from "@cartforge/types";
import { Button, Card, CardBody, CardHeader, Skeleton } from "@cartforge/ui";
import { API_BASE } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";

/** Loads one private screenshot with the session cookie and store header. */
function useProofImage(orderId: string, proofId: string, storeId: string | null) {
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({
    url: null,
    failed: false,
  });
  useEffect(() => {
    if (!storeId) return;
    const ctrl = new AbortController();
    let url: string | null = null;
    fetch(`${API_BASE}/orders/${orderId}/payment-proofs/${proofId}`, {
      headers: { [HEADERS.STORE_ID]: storeId },
      credentials: "same-origin",
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => {
        url = URL.createObjectURL(b);
        setState({ url, failed: false });
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setState({ url: null, failed: true });
      });
    return () => {
      ctrl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [orderId, proofId, storeId]);
  return state;
}

function Proof({
  orderId,
  proof,
  storeId,
  index,
}: {
  orderId: string;
  proof: OrderDetail["payment_proofs"][number];
  storeId: string | null;
  index: number;
}) {
  const img = useProofImage(orderId, proof.id, storeId);
  return (
    <li className="flex flex-col gap-2" data-testid="payment-proof">
      <div className="overflow-hidden rounded-md border border-border bg-surface-sunken">
        {img.url ? (
          <a href={img.url} target="_blank" rel="noreferrer" title="Open full size">
            <img
              src={img.url}
              alt={`Payment screenshot ${index + 1}`}
              width={proof.width}
              height={proof.height}
              className="max-h-80 w-full object-contain"
            />
          </a>
        ) : img.failed ? (
          <p className="flex items-center gap-2 p-4 text-sm text-fg-muted">
            <ImageOff aria-hidden className="size-4" /> This screenshot couldn&apos;t be loaded.
          </p>
        ) : (
          <Skeleton className="h-48 w-full" />
        )}
      </div>
      <p className="text-xs text-fg-muted">
        Sent {formatDateTime(proof.created_at)}
        {proof.reference && (
          <>
            {" "}
            · Transaction ID <span className="font-medium text-fg">{proof.reference}</span>
          </>
        )}
      </p>
    </li>
  );
}

/**
 * Screenshots the customer uploaded after paying by bank or wallet transfer. Staff check
 * their account or wallet, then use Mark as paid.
 */
export function PaymentProofs({
  order,
  canMarkPaid,
  onMarkPaid,
}: {
  order: OrderDetail;
  canMarkPaid: boolean;
  onMarkPaid: () => void;
}) {
  const storeId = useSession().store?.store_id ?? null;
  if (!order.payment_proofs.length) return null;
  return (
    <Card>
      <CardHeader
        title="Payment screenshots"
        description={
          canMarkPaid
            ? "The customer says they've paid. Check that the money arrived, then mark the order as paid."
            : "What the customer sent as proof of payment."
        }
        actions={
          canMarkPaid ? (
            <Button size="sm" onClick={onMarkPaid}>
              Mark as paid
            </Button>
          ) : undefined
        }
      />
      <CardBody>
        <ul className="grid gap-4 sm:grid-cols-2">
          {order.payment_proofs.map((p, i) => (
            <Proof key={p.id} orderId={order.id} proof={p} storeId={storeId} index={i} />
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
