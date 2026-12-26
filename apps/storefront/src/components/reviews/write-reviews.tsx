"use client";

import Link from "next/link";
import { useState } from "react";
import type { ReviewNameFormat, ReviewRequestView } from "@cartforge/types";
import { submitReview } from "@/app/actions/review-requests";
import { ReviewForm } from "./review-form";
import { Stars } from "./stars";

/** The page a review-request email links to: one card per product from the order. */
export function WriteReviews({
  token,
  view,
  nameFormat,
}: {
  token: string;
  view: ReviewRequestView;
  nameFormat?: ReviewNameFormat;
}) {
  const [products, setProducts] = useState(view.products);
  const [authorName, setAuthorName] = useState(view.author_name);
  const [open, setOpen] = useState<string | null>(
    view.products.find((p) => !p.review)?.product_id ?? null,
  );
  const [thanks, setThanks] = useState<Record<string, string>>({});
  const done = products.filter((p) => p.review).length;

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl">
        {products.length === 1 ? "Review your purchase" : "Review your order"}
      </h1>
      <p className="mt-2 text-muted">
        {view.first_name ? `Hi ${view.first_name}, thank` : "Thank"} you for your order{" "}
        {view.order_name}. Tell other shoppers what you think.
      </p>
      {products.length > 1 && (
        <p className="mt-1 text-sm text-muted">
          {done} of {products.length} reviewed
        </p>
      )}

      {products.length === 0 ? (
        <p className="mt-8">The products from this order are no longer available to review.</p>
      ) : (
        <ul className="mt-8 flex flex-col gap-4">
          {products.map((p) => {
            const isOpen = open === p.product_id;
            const headingId = `rv-${p.product_id}`;
            return (
              <li
                key={p.product_id}
                className="rounded-[var(--sf-box-radius)] border border-line p-4 sm:p-5"
              >
                <section aria-labelledby={headingId}>
                  <div className="flex items-center gap-4">
                    {p.image_url ? (
                      <img
                        src={p.image_url}
                        alt=""
                        loading="lazy"
                        className="size-16 shrink-0 rounded-[var(--sf-box-radius)] border border-line object-cover"
                      />
                    ) : (
                      <div className="size-16 shrink-0 rounded-[var(--sf-box-radius)] bg-surface" />
                    )}
                    <div className="min-w-0 flex-1">
                      <h2 id={headingId} className="text-lg leading-snug">
                        {p.title}
                      </h2>
                      {p.variant_title && <p className="text-sm text-muted">{p.variant_title}</p>}
                      {p.review && !isOpen && (
                        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                          <Stars rating={p.review.rating} size={14} />
                          <span className="text-muted">
                            {p.review.status === "published"
                              ? "Published"
                              : p.review.status === "pending"
                                ? "Waiting for the store's approval"
                                : "Saved"}
                          </span>
                        </p>
                      )}
                    </div>
                    {!isOpen && (
                      <button
                        type="button"
                        className="sf-button shrink-0"
                        data-variant={p.review ? "outline" : undefined}
                        onClick={() => setOpen(p.product_id)}
                        aria-label={`${p.review ? "Edit your review of" : "Write a review of"} ${p.title}`}
                      >
                        {p.review ? "Edit" : "Write a review"}
                      </button>
                    )}
                  </div>
                  {thanks[p.product_id] && !isOpen && (
                    <p role="status" className="mt-3 text-sm">
                      {thanks[p.product_id]}
                    </p>
                  )}
                  {isOpen && (
                    <ReviewForm
                      key={p.review?.id ?? p.product_id}
                      own={p.review}
                      authorName={authorName}
                      nameFormat={nameFormat}
                      questions={p.questions}
                      video={{ token }}
                      onCancel={p.review ? () => setOpen(null) : undefined}
                      send={async (fd) => {
                        fd.set("product_id", p.product_id);
                        const r = await submitReview(token, fd);
                        if (!r.ok) return r;
                        const review = r.review;
                        const next = products.map((x) =>
                          x.product_id === p.product_id ? { ...x, review } : x,
                        );
                        setProducts(next);
                        setAuthorName(review.author_name);
                        setThanks((t) => ({
                          ...t,
                          [p.product_id]:
                            review.status === "published"
                              ? "Thank you! Your review is now on the product page."
                              : "Thank you! Your review will appear once the store has approved it.",
                        }));
                        setOpen(next.find((x) => !x.review)?.product_id ?? null);
                        return { ok: true };
                      }}
                    />
                  )}
                </section>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-10 text-sm text-muted">
        Reviews are public. Don&apos;t want these emails?{" "}
        <Link href={`/reviews/unsubscribe/${token}`} className="underline underline-offset-2">
          Unsubscribe from review emails
        </Link>
      </p>
    </div>
  );
}
