"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { uploadPaymentProof, type PaymentProofState } from "@/app/actions/payment-proof";
import { SubmitButton } from "@/components/submit-button";

/**
 * "Already paid? Send us your screenshot": shown on the order page for bank and wallet
 * transfers. The store checks its account, then marks the order paid.
 */
export function PaymentProofForm({
  orderId,
  orderKey,
  again,
}: {
  orderId: string;
  orderKey: string;
  /** A screenshot was sent before: this one is an extra. */
  again: boolean;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<PaymentProofState, FormData>(
    uploadPaymentProof.bind(null, orderId, orderKey),
    { status: "idle" },
  );
  useEffect(() => {
    if (state.status === "sent") router.refresh();
  }, [state, router]);
  const err = state.status === "error" ? state : null;

  return (
    <form
      action={action}
      className="mt-4 flex flex-col gap-3 border-t border-line pt-4"
      data-testid="payment-proof-form"
    >
      <div>
        <h3 className="font-body text-base font-semibold">
          {again ? "Send another screenshot" : "Already paid? Send your payment screenshot"}
        </h3>
        <p className="mt-1 text-sm text-muted">
          Upload a screenshot of the transfer. The store checks that the money arrived and then
          confirms your order.
        </p>
      </div>
      {err && (
        <p role="alert" className="text-sm text-error">
          {err.message}
        </p>
      )}
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Screenshot</span>
        <input
          type="file"
          name="screenshot"
          accept="image/jpeg,image/png,image/webp"
          required
          aria-invalid={!!err?.errors.screenshot}
          className="text-sm"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">
          Transaction ID <span className="font-normal text-muted">(optional)</span>
        </span>
        <input
          type="text"
          name="reference"
          maxLength={120}
          autoComplete="off"
          className="sf-field w-full"
        />
      </label>
      <SubmitButton pending={pending} pendingLabel="Sending…" className="sf-button self-start">
        Send screenshot
      </SubmitButton>
    </form>
  );
}
