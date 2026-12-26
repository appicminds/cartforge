"use client";

import Link from "next/link";
import { useState } from "react";
import type { StorefrontSignupResult } from "@cartforge/types";
import type { ConfirmSignup } from "./types";

export function ConfirmEmail({
  token,
  storeName,
  confirmSignup,
}: {
  token: string;
  storeName: string;
  /** The storefront app's server action. */
  confirmSignup: ConfirmSignup;
}) {
  const [state, setState] = useState<"ask" | "pending" | "bad" | StorefrontSignupResult>(
    token ? "ask" : "bad",
  );
  const [copied, setCopied] = useState(false);

  if (state === "bad")
    return (
      <>
        <h1 className="text-3xl">This link doesn&apos;t work</h1>
        <p className="mt-3 text-muted">
          It may have expired. Sign up again on our store and we&apos;ll send you a new one.
        </p>
        <Link href="/" className="sf-button mt-8">
          Go to {storeName}
        </Link>
      </>
    );
  if (state === "ask" || state === "pending")
    return (
      <>
        <h1 className="text-3xl">Confirm your email</h1>
        <p className="mt-3 text-muted">
          One click to join the {storeName} list and get emails from us.
        </p>
        <button
          type="button"
          className="sf-button mt-8"
          disabled={state === "pending"}
          onClick={async () => {
            setState("pending");
            setState((await confirmSignup(token)) ?? "bad");
          }}
        >
          {state === "pending" ? "Confirming…" : "Yes, sign me up"}
        </button>
      </>
    );
  return (
    <>
      <h1 className="text-3xl">You&apos;re in</h1>
      <p className="mt-3 text-muted">
        {state.code ? "Here's your code. We emailed it to you too." : "Thanks for signing up."}
      </p>
      {state.code && (
        <div className="mt-6 flex flex-col items-center gap-2">
          <span className="rounded-[var(--sf-box-radius)] border border-dashed border-line px-5 py-2.5 font-mono text-xl tracking-[0.12em]">
            {state.code}
          </span>
          <button
            type="button"
            className="text-sm underline underline-offset-4"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(state.code!);
                setCopied(true);
              } catch {
                // Copy by hand.
              }
            }}
          >
            {copied ? "Copied" : "Copy code"}
          </button>
        </div>
      )}
      <Link href="/" className="sf-button mt-8">
        Start shopping
      </Link>
    </>
  );
}
