"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { UnsubscribeWishlistAction } from "./types";

export function UnsubscribeWishlist({
  token,
  storeName,
  already,
  unsubscribe,
}: {
  token: string;
  storeName: string;
  already: boolean;
  /** The storefront's server action. */
  unsubscribe: UnsubscribeWishlistAction;
}) {
  const [done, setDone] = useState(already);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();

  return (
    <div className="mx-auto max-w-md text-center">
      {done ? (
        <div role="status">
          <h1 className="text-3xl">You&apos;re unsubscribed</h1>
          <p className="mt-3 text-muted">
            {storeName} won&apos;t email you about price drops, low stock or your wishlist any more.
            Back-in-stock emails you asked for still arrive.
          </p>
        </div>
      ) : (
        <>
          <h1 className="text-3xl">Stop wishlist emails?</h1>
          <p className="mt-3 text-muted">
            {storeName} will no longer email you about price drops, low stock or your wishlist.
            Back-in-stock emails you asked for still arrive.
          </p>
          {failed && (
            <p role="alert" className="mt-4 text-sm text-error">
              That didn&apos;t work. Please try again.
            </p>
          )}
          <button
            type="button"
            className="sf-button mt-6"
            disabled={pending}
            aria-busy={pending}
            onClick={() =>
              start(async () => {
                const r = await unsubscribe(token);
                setFailed(!r.ok);
                if (r.ok) setDone(true);
              })
            }
          >
            {pending ? "Unsubscribing…" : "Unsubscribe"}
          </button>
        </>
      )}
      <p className="mt-6 text-sm">
        <Link href="/wishlist" className="underline underline-offset-2">
          View my wishlist
        </Link>
      </p>
    </div>
  );
}
