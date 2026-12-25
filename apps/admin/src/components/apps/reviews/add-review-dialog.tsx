"use client";

import { useEffect, useId, useState } from "react";
import { ImageIcon, Search, X } from "lucide-react";
import type { ProductListItem } from "@cartforge/types";
import {
  Button,
  Dialog,
  Field,
  IconButton,
  Input,
  Label,
  Select,
  Spinner,
  Textarea,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { useProductList } from "@/lib/products";
import { useReviewAction } from "@/lib/reviews";
import { useDebounced } from "@/lib/use-debounced";
import { StarInput } from "./stars";

interface Draft {
  product: ProductListItem | null;
  rating: number;
  title: string;
  body: string;
  author_name: string;
  author_email: string;
  submitted_on: string;
  status: "published" | "pending";
}

const today = () => new Date().toISOString().slice(0, 10);
const EMPTY = (): Draft => ({
  product: null,
  rating: 0,
  title: "",
  body: "",
  author_name: "",
  author_email: "",
  submitted_on: today(),
  status: "published",
});

type Errors = Partial<Record<keyof Draft | "product_id" | "submitted_at", string>>;

function check(d: Draft): Errors {
  const e: Errors = {};
  if (!d.product) e.product = "Choose a product";
  if (d.rating < 1) e.rating = "Choose 1 to 5 stars";
  if (!d.author_name.trim()) e.author_name = "Enter the reviewer's name";
  if (d.author_email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.author_email.trim()))
    e.author_email = "Enter a valid email";
  if (!d.submitted_on) e.submitted_on = "Enter a date";
  else if (d.submitted_on > today()) e.submitted_on = "Can't be in the future";
  return e;
}

/**
 * Apps → Reviews → Add review: a review the store got some other way (email,
 * a market stall). It's marked as added by the store and never as verified.
 */
export function AddReviewDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const action = useReviewAction();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const ratingLabel = useId();

  useEffect(() => {
    if (open) {
      setDraft(EMPTY());
      setErrors({});
    }
  }, [open]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const submit = async () => {
    const found = check(draft);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    // A date picked as "today" keeps the current time so it sorts above older reviews.
    const submitted_at =
      draft.submitted_on === today()
        ? new Date().toISOString()
        : new Date(`${draft.submitted_on}T12:00:00`).toISOString();
    try {
      await action.mutateAsync({
        kind: "create",
        body: {
          product_id: draft.product!.id,
          rating: draft.rating,
          title: draft.title.trim() || null,
          body: draft.body.trim(),
          author_name: draft.author_name.trim(),
          author_email: draft.author_email.trim() || null,
          submitted_at,
          status: draft.status,
        },
      });
      toast.success(draft.status === "published" ? "Review published" : "Review added to Pending");
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.fields.length) {
        const next: Errors = {};
        for (const f of e.fields) {
          const key =
            f.path === "product_id"
              ? "product"
              : f.path === "submitted_at"
                ? "submitted_on"
                : f.path;
          next[key as keyof Errors] = f.message;
        }
        setErrors(next);
      } else toast.error(e instanceof Error ? e.message : "Couldn't add the review");
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add review"
      description="For a review you got another way, like by email. It shows as added by the store, not as a verified buyer."
      className="max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={action.isPending}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={action.isPending}>
            Add review
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <ProductPicker
          value={draft.product}
          onChange={(p) => set("product", p)}
          error={errors.product}
        />
        <div className="space-y-1.5">
          <p id={ratingLabel} className="text-sm font-medium text-fg">
            Rating
          </p>
          <StarInput
            value={draft.rating}
            onChange={(n) => set("rating", n)}
            invalid={Boolean(errors.rating)}
            labelledBy={ratingLabel}
          />
          {errors.rating && (
            <p role="alert" className="text-xs text-danger">
              {errors.rating}
            </p>
          )}
        </div>
        <Field label="Title (optional)">
          {(f) => (
            <Input
              id={f.id}
              value={draft.title}
              maxLength={120}
              onChange={(e) => set("title", e.target.value)}
            />
          )}
        </Field>
        <Field label="Review">
          {(f) => (
            <Textarea
              id={f.id}
              rows={4}
              value={draft.body}
              maxLength={5000}
              onChange={(e) => set("body", e.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Reviewer's name" required error={errors.author_name}>
            {(f) => (
              <Input
                id={f.id}
                aria-describedby={f.describedBy}
                invalid={f.invalid}
                value={draft.author_name}
                maxLength={80}
                autoComplete="off"
                onChange={(e) => set("author_name", e.target.value)}
              />
            )}
          </Field>
          <Field label="Reviewer's email (optional)" error={errors.author_email}>
            {(f) => (
              <Input
                id={f.id}
                aria-describedby={f.describedBy}
                invalid={f.invalid}
                type="email"
                value={draft.author_email}
                autoComplete="off"
                onChange={(e) => set("author_email", e.target.value)}
              />
            )}
          </Field>
          <Field label="Date of review" error={errors.submitted_on}>
            {(f) => (
              <Input
                id={f.id}
                aria-describedby={f.describedBy}
                invalid={f.invalid}
                type="date"
                max={today()}
                value={draft.submitted_on}
                onChange={(e) => set("submitted_on", e.target.value)}
              />
            )}
          </Field>
          <Field label="Status">
            {(f) => (
              <Select
                id={f.id}
                value={draft.status}
                onChange={(e) => set("status", e.target.value as Draft["status"])}
              >
                <option value="published">Published</option>
                <option value="pending">Pending</option>
              </Select>
            )}
          </Field>
        </div>
      </form>
    </Dialog>
  );
}

/** Search the catalog and pick one product. */
export function ProductPicker({
  value,
  onChange,
  error,
  label = "Product",
}: {
  value: ProductListItem | null;
  onChange: (p: ProductListItem | null) => void;
  error?: string;
  label?: string;
}) {
  const [q, setQ] = useState("");
  const debounced = useDebounced(q.trim(), 250);
  const list = useProductList({
    q: debounced || undefined,
    sort: "title",
    order: "asc",
    page: 1,
    page_size: 6,
  });
  const labelId = useId();
  const errorId = useId();

  return (
    <div className="space-y-1.5">
      <Label id={labelId}>{label}</Label>
      {value ? (
        <div className="flex items-center gap-3 rounded-lg border border-border p-2">
          <Thumb url={value.thumbnail_url} />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">{value.title}</span>
          <IconButton label="Change product" icon={<X />} onClick={() => onChange(null)} />
        </div>
      ) : (
        <>
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
            />
            <Input
              type="search"
              aria-labelledby={labelId}
              aria-describedby={error ? errorId : undefined}
              aria-invalid={Boolean(error) || undefined}
              placeholder="Search products"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-8"
            />
          </div>
          <div
            role="radiogroup"
            aria-labelledby={labelId}
            className="max-h-56 overflow-y-auto rounded-lg border border-border"
          >
            {list.isPending ? (
              <div className="flex justify-center p-4">
                <Spinner />
              </div>
            ) : !list.data?.data.length ? (
              <p className="p-3 text-sm text-fg-muted">No products match “{debounced}”.</p>
            ) : (
              list.data.data.map((p) => (
                <label
                  key={p.id}
                  className="flex cursor-pointer items-center gap-3 border-b border-border p-2 last:border-b-0 hover:bg-surface-hover has-[:focus-visible]:bg-surface-hover"
                >
                  <input
                    type="radio"
                    name="review-product"
                    className="size-4 accent-primary"
                    onChange={() => onChange(p)}
                  />
                  <Thumb url={p.thumbnail_url} />
                  <span className="min-w-0 flex-1 truncate text-sm text-fg">{p.title}</span>
                </label>
              ))
            )}
          </div>
        </>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function Thumb({ url }: { url: string | null }) {
  return url ? (
    <img
      src={url}
      alt=""
      className="size-9 shrink-0 rounded-md border border-border object-cover"
    />
  ) : (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-surface-sunken text-fg-subtle">
      <ImageIcon aria-hidden className="size-4" />
    </span>
  );
}
