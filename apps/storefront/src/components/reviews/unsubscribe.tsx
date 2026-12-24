"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { unsubscribeReviews } from "@/app/actions/review-requests";

export function UnsubscribeReviews({
  token,
  storeName,
  already,
}: {
  token: string;
  storeName: string;
  already: boolean;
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
            {storeName} won&apos;t send you any more review requests. Order updates still arrive as
            usual.
          </p>
        </div>
      ) : (
        <>
          <h1 className="text-3xl">Stop review emails?</h1>
          <p className="mt-3 text-muted">
            {storeName} will no longer ask you to review your orders. Order updates still arrive as
            usual.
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
                const r = await unsubscribeReviews(token);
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
        <Link href={`/reviews/write/${token}`} className="underline underline-offset-2">
          Write a review instead
        </Link>
      </p>
    </div>
  );
}
