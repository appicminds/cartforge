"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import {
  REVIEW_MAX_PHOTOS,
  REVIEW_PHOTO_MAX_BYTES,
  type ReviewRequestOwnReview,
  type ReviewRequestProduct,
  type ReviewRequestView,
} from "@cartforge/types";
import { submitReview } from "@/app/actions/review-requests";
import { FieldError } from "@/components/checkout/fields";
import { Stars } from "./stars";

const STAR =
  "M12 2.5l2.94 5.96 6.56.95-4.75 4.63 1.12 6.54L12 17.5l-5.87 3.08 1.12-6.54L2.5 9.41l6.56-.95L12 2.5z";
const RATING_WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

/** Photos are resized in the browser first: phone photos are large, uploads stay quick. */
const MAX_EDGE = 1600;
async function shrink(file: File): Promise<File> {
  if (file.type === "image/gif") return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file; // The server checks it either way.
  }
}

type NewPhoto = { key: string; file: File; preview: string };

function StarPicker({
  value,
  onChange,
  error,
  idPrefix,
}: {
  value: number;
  onChange: (n: number) => void;
  error?: string;
  idPrefix: string;
}) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <fieldset aria-describedby={error ? `${idPrefix}-rating-err` : undefined}>
      <legend className="mb-1 block text-sm">Your rating</legend>
      <div className="flex items-center gap-3">
        <div className="flex" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <label
              key={n}
              className="relative cursor-pointer p-0.5"
              onMouseEnter={() => setHover(n)}
            >
              <input
                type="radio"
                name="rating"
                value={n}
                checked={value === n}
                onChange={() => onChange(n)}
                className="peer sr-only"
              />
              <span className="sr-only">{`${n} ${n === 1 ? "star" : "stars"}, ${RATING_WORDS[n]}`}</span>
              <svg
                viewBox="0 0 24 24"
                width={32}
                height={32}
                aria-hidden
                className="block rounded text-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-current"
              >
                <path
                  d={STAR}
                  fill={n <= shown ? "currentColor" : "none"}
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
              </svg>
            </label>
          ))}
        </div>
        <span className="text-sm text-muted" aria-hidden>
          {RATING_WORDS[shown]}
        </span>
      </div>
      <FieldError id={`${idPrefix}-rating-err`} message={error} />
    </fieldset>
  );
}

function ReviewForm({
  token,
  product,
  authorName,
  onSaved,
  onCancel,
}: {
  token: string;
  product: ReviewRequestProduct;
  authorName: string;
  onSaved: (r: ReviewRequestOwnReview) => void;
  onCancel?: () => void;
}) {
  const id = useId().replace(/:/g, "");
  const own = product.review;
  const [rating, setRating] = useState(own?.rating ?? 0);
  const [kept, setKept] = useState(own?.media ?? []);
  const [photos, setPhotos] = useState<NewPhoto[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const room = REVIEW_MAX_PHOTOS - kept.length - photos.length;

  const urls = useRef(new Set<string>());
  useEffect(() => {
    const all = urls.current;
    return () => all.forEach((u) => URL.revokeObjectURL(u));
  }, []);
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  const addFiles = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (fileInput.current) fileInput.current.value = "";
    const images = files.filter((f) => f.type.startsWith("image/"));
    const errs: string[] = [];
    if (images.length < files.length) errs.push("Only photos can be added.");
    if (images.length > room) errs.push(`Add up to ${REVIEW_MAX_PHOTOS} photos.`);
    const ready: NewPhoto[] = [];
    for (const f of images.slice(0, Math.max(0, room))) {
      const small = await shrink(f);
      if (small.size > REVIEW_PHOTO_MAX_BYTES) {
        errs.push(`${f.name} is over 5 MB.`);
        continue;
      }
      const preview = URL.createObjectURL(small);
      urls.current.add(preview);
      ready.push({ key: `${f.name}-${Math.random()}`, file: small, preview });
    }
    setPhotos((p) => [...p, ...ready]);
    setErrors(({ photos: _, ...rest }) =>
      errs.length ? { ...rest, photos: errs.join(" ") } : rest,
    );
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.delete("photos-picker");
    const local: Record<string, string> = {};
    if (!rating) local.rating = "Choose a star rating";
    if (!String(fd.get("author_name") ?? "").trim()) local.author_name = "Enter the name to show";
    if (Object.keys(local).length) {
      setErrors(local);
      setMessage("Please check the highlighted fields.");
      return;
    }
    fd.set("product_id", product.product_id);
    fd.set("rating", String(rating));
    fd.set("keep_media_ids", kept.map((m) => m.id).join(","));
    for (const p of photos) fd.append("photos", p.file);
    start(async () => {
      const r = await submitReview(token, fd);
      if (r.ok) {
        onSaved(r.review);
        return;
      }
      setErrors(r.errors);
      setMessage(r.message);
    });
  };

  const err = (k: string) => errors[k];
  const field = (k: string) => ({
    id: `${id}-${k}`,
    name: k,
    "aria-invalid": err(k) ? true : undefined,
    "aria-describedby": err(k) ? `${id}-${k}-err` : undefined,
    className: `sf-field w-full ${err(k) ? "border-sale" : ""}`,
  });

  return (
    <form onSubmit={submit} noValidate className="mt-4 flex flex-col gap-4">
      {message && (
        <p
          ref={messageRef}
          tabIndex={-1}
          role="alert"
          className="rounded-[var(--sf-box-radius)] border border-sale p-3 text-sm text-sale"
        >
          {message}
        </p>
      )}
      <StarPicker value={rating} onChange={setRating} error={err("rating")} idPrefix={id} />
      <div>
        <label htmlFor={`${id}-title`} className="mb-1 block text-sm">
          Title <span className="text-muted">(optional)</span>
        </label>
        <input {...field("title")} maxLength={120} defaultValue={own?.title ?? ""} />
        <FieldError id={`${id}-title-err`} message={err("title")} />
      </div>
      <div>
        <label htmlFor={`${id}-body`} className="mb-1 block text-sm">
          Your review <span className="text-muted">(optional)</span>
        </label>
        <textarea
          {...field("body")}
          rows={5}
          maxLength={5000}
          defaultValue={own?.body ?? ""}
          placeholder="What did you like? How do you use it?"
        />
        <FieldError id={`${id}-body-err`} message={err("body")} />
      </div>
      <div>
        <label htmlFor={`${id}-author_name`} className="mb-1 block text-sm">
          Name shown with your review
        </label>
        <input
          {...field("author_name")}
          maxLength={80}
          required
          autoComplete="off"
          defaultValue={own?.author_name ?? authorName}
          aria-describedby={`${id}-author_name-hint${err("author_name") ? ` ${id}-author_name-err` : ""}`}
        />
        <p id={`${id}-author_name-hint`} className="mt-1 text-sm text-muted">
          Your email address is never shown.
        </p>
        <FieldError id={`${id}-author_name-err`} message={err("author_name")} />
      </div>

      <div>
        <p id={`${id}-photos-label`} className="mb-1 text-sm">
          Photos <span className="text-muted">(optional, up to {REVIEW_MAX_PHOTOS})</span>
        </p>
        <ul className="flex flex-wrap gap-2" aria-labelledby={`${id}-photos-label`}>
          {kept.map((m, n) => (
            <li key={m.id} className="relative">
              <img
                src={m.thumbnail_url ?? m.url}
                alt={`Photo ${n + 1}`}
                className="size-20 rounded-[var(--sf-box-radius)] border border-line object-cover"
              />
              <button
                type="button"
                onClick={() => setKept((k) => k.filter((x) => x.id !== m.id))}
                className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border border-line bg-bg text-xs"
                aria-label={`Remove photo ${n + 1}`}
              >
                ✕
              </button>
            </li>
          ))}
          {photos.map((p, n) => (
            <li key={p.key} className="relative">
              <img
                src={p.preview}
                alt={`New photo ${n + 1}`}
                className="size-20 rounded-[var(--sf-box-radius)] border border-line object-cover"
              />
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(p.preview);
                  urls.current.delete(p.preview);
                  setPhotos((list) => list.filter((x) => x.key !== p.key));
                }}
                className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border border-line bg-bg text-xs"
                aria-label={`Remove new photo ${n + 1}`}
              >
                ✕
              </button>
            </li>
          ))}
          {room > 0 && (
            <li>
              <label className="grid size-20 cursor-pointer place-items-center rounded-[var(--sf-box-radius)] border border-dashed border-line text-center text-xs text-muted focus-within:outline-2 focus-within:outline-offset-2">
                <span aria-hidden className="text-2xl leading-none">
                  +
                </span>
                <span>Add photos</span>
                <input
                  ref={fileInput}
                  type="file"
                  name="photos-picker"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  aria-describedby={err("photos") ? `${id}-photos-err` : undefined}
                  onChange={(e) => void addFiles(e.currentTarget.files)}
                />
              </label>
            </li>
          )}
        </ul>
        <FieldError id={`${id}-photos-err`} message={err("photos")} />
      </div>

      <div className="flex flex-wrap gap-3">
        <button type="submit" className="sf-button" disabled={pending} aria-busy={pending}>
          {pending ? "Sending…" : own ? "Save changes" : "Submit review"}
        </button>
        {onCancel && (
          <button type="button" className="sf-button" data-variant="outline" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

/** The page a review-request email links to: one card per product from the order. */
export function WriteReviews({ token, view }: { token: string; view: ReviewRequestView }) {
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
                      token={token}
                      product={p}
                      authorName={authorName}
                      onCancel={p.review ? () => setOpen(null) : undefined}
                      onSaved={(review) => {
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
