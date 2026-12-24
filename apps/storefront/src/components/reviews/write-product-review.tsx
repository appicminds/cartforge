"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ReviewFormMode, ReviewNameFormat, ReviewQuestion } from "@cartforge/types";
import { reviewFormAccess, submitProductReview } from "@/app/actions/review-requests";
import { ReviewForm } from "./review-form";

type Stage = "closed" | "sign-in" | "open" | "done";

/**
 * "Write a review" on the product page. Sign-in is checked only when the button is
 * pressed, so the page itself stays cached. After signing in the shopper comes back
 * with ?review=1 and the form opens.
 */
export function WriteProductReview({
  handle,
  mode,
  questions,
  nameFormat,
}: {
  handle: string;
  mode: ReviewFormMode;
  questions: ReviewQuestion[];
  nameFormat?: ReviewNameFormat;
}) {
  const [stage, setStage] = useState<Stage>("closed");
  const [signedIn, setSignedIn] = useState(false);
  const [thanks, setThanks] = useState("");
  const [checking, start] = useTransition();
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const loginHref = `/account/login?next=${encodeURIComponent(`/products/${handle}?review=1`)}`;

  const openForm = () =>
    start(async () => {
      const { signed_in } = await reviewFormAccess();
      setSignedIn(signed_in);
      setStage(mode === "customers" && !signed_in ? "sign-in" : "open");
    });

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("review") === "1") {
      document.getElementById("reviews")?.scrollIntoView();
      openForm();
    }
    // Runs once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (stage !== "closed") panel.current?.focus();
  }, [stage]);

  const close = () => {
    setStage("closed");
    button.current?.focus();
  };

  return (
    <div className="mb-8">
      {stage === "closed" && (
        <button
          ref={button}
          type="button"
          className="sf-button"
          onClick={openForm}
          disabled={checking}
          aria-busy={checking}
        >
          Write a review
        </button>
      )}

      {stage !== "closed" && (
        <div
          ref={panel}
          tabIndex={-1}
          role="region"
          aria-label="Write a review"
          className="rounded-[var(--sf-card-radius)] border border-line p-6 outline-none"
        >
          {stage === "sign-in" && (
            <>
              <h3 className="text-lg font-semibold">Sign in to write a review</h3>
              <p className="mt-1 text-muted">Reviews on this store are written by its customers.</p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link href={loginHref} className="sf-button">
                  Sign in
                </Link>
                <button type="button" className="sf-button" data-variant="outline" onClick={close}>
                  Cancel
                </button>
              </div>
            </>
          )}

          {stage === "open" && (
            <>
              <h3 className="text-lg font-semibold">Write a review</h3>
              <ReviewForm
                authorName=""
                nameFormat={nameFormat}
                askEmail={!signedIn}
                guard
                questions={questions}
                video={{ product_handle: handle }}
                onCancel={close}
                send={async (fd) => {
                  const r = await submitProductReview(handle, fd);
                  if (r.ok) {
                    setThanks(
                      r.status === "published"
                        ? "Thank you! Your review is now on this page. It may take a minute to show."
                        : "Thank you! Your review will appear once the store has approved it.",
                    );
                    setStage("done");
                    return { ok: true };
                  }
                  if (r.sign_in) {
                    setStage("sign-in");
                    return { ok: true };
                  }
                  return r;
                }}
              />
            </>
          )}

          {stage === "done" && (
            <p role="status" className="font-semibold">
              {thanks}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
