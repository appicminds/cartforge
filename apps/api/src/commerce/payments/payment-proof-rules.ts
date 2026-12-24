import { PAYMENT_PROOF_METHODS } from "@cartforge/types";

/** Bank or wallet transfer, unpaid and not canceled: a payment screenshot helps. */
export function acceptsPaymentProof(o: {
  payment_method: string | null;
  payment_status: string;
  canceled_at: Date | null;
}): boolean {
  return (
    !!o.payment_method &&
    (PAYMENT_PROOF_METHODS as readonly string[]).includes(o.payment_method) &&
    o.payment_status === "pending" &&
    !o.canceled_at
  );
}
