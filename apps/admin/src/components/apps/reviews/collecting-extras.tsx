"use client";

import { useState } from "react";
import { Check, Copy, X } from "lucide-react";
import type { ProductListItem } from "@cartforge/types";
import type { ReviewsSettings } from "@cartforge/validation";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  IconButton,
  Input,
  Select,
} from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { formatDate } from "@/lib/format";
import { useReviewExcludedProducts, useReviewGoogleFeed } from "@/lib/reviews";
import { ProductPicker, Thumb } from "./add-review-dialog";

type Feed = Pick<
  ReviewsSettings,
  "google_feed_enabled" | "google_feed_id_source" | "google_feed_id_prefix"
>;

export const FEED_PREFIX = /^[A-Za-z0-9_.:-]*$/;

const ID_SOURCES: { value: ReviewsSettings["google_feed_id_source"]; label: string }[] = [
  { value: "sku", label: "SKU" },
  { value: "barcode", label: "Barcode (GTIN)" },
  { value: "id", label: "Product ID" },
  { value: "none", label: "Leave out (match by product link)" },
];

/**
 * Settings → Collecting → Google Shopping (docs/APPS.md §6.14): reviews as a product review
 * feed for Merchant Center, so star ratings can show in Google Shopping and ads.
 */
export function GoogleFeedCard({
  value,
  onChange,
  error,
}: {
  value: Feed;
  onChange: (v: Partial<Feed>) => void;
  error?: string;
}) {
  const feed = useReviewGoogleFeed().data;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!feed?.url) return;
    try {
      await navigator.clipboard.writeText(feed.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  const live = feed?.enabled;
  return (
    <Card>
      <CardHeader
        title="Google Shopping"
        description="Share your reviews with Google, so star ratings can show next to your products in Google Shopping and ads."
      />
      <CardBody className="flex flex-col gap-4">
        <Toggle
          label="Share reviews with Google"
          description="Published reviews with text, written by your customers. Reviews you added yourself are left out."
          checked={value.google_feed_enabled}
          onChange={(v) => onChange({ google_feed_enabled: v })}
        />
        {value.google_feed_enabled && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Match products by"
                hint="Use what your Google product feed uses, so each review finds its product."
              >
                {({ id, describedBy }) => (
                  <Select
                    id={id}
                    aria-describedby={describedBy}
                    value={value.google_feed_id_source}
                    onChange={(e) =>
                      onChange({
                        google_feed_id_source: e.target
                          .value as ReviewsSettings["google_feed_id_source"],
                      })
                    }
                  >
                    {ID_SOURCES.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              {(value.google_feed_id_source === "sku" || value.google_feed_id_source === "id") && (
                <Field
                  label="Start of each ID (optional)"
                  hint="Only if your product feed's IDs start with something, like a country code: US_"
                  error={error}
                >
                  {({ id, describedBy, invalid }) => (
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      invalid={invalid}
                      value={value.google_feed_id_prefix}
                      maxLength={40}
                      onChange={(e) => onChange({ google_feed_id_prefix: e.target.value })}
                      className="max-w-48 font-mono"
                    />
                  )}
                </Field>
              )}
            </div>
            <div className="flex flex-col gap-2 rounded-lg bg-surface-sunken p-3">
              <p className="text-sm font-medium text-fg">Feed address</p>
              {feed?.url ? (
                <div className="flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 break-all text-xs text-fg">{feed.url}</code>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={copy}
                    disabled={!live}
                    aria-label={copied ? "Feed address copied" : "Copy feed address"}
                  >
                    {copied ? (
                      <Check aria-hidden className="size-4" />
                    ) : (
                      <Copy aria-hidden className="size-4" />
                    )}
                    {copied ? "Copied" : "Copy"}
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-fg-muted">
                  Your store needs a web address first. Add one under Settings › Domains.
                </p>
              )}
              <p className="text-xs text-fg-muted">
                {live
                  ? `In Google Merchant Center, add this address as a product reviews feed. ${
                      feed.review_count === 1 ? "1 review" : `${feed.review_count} reviews`
                    } in the feed${feed.last_updated ? `, last changed ${formatDate(feed.last_updated)}` : ""}.`
                  : "Save to turn the feed on, then add this address in Google Merchant Center."}
              </p>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
}

/** More options → products that never get an automatic review request. */
export function ExcludedProducts({
  ids,
  onChange,
}: {
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  const saved = useReviewExcludedProducts().data ?? [];
  const [added, setAdded] = useState<ProductListItem[]>([]);
  const [picking, setPicking] = useState<ProductListItem | null>(null);
  const known = new Map<string, { title: string; thumbnail_url: string | null }>();
  for (const p of saved) known.set(p.id, p);
  for (const p of added) known.set(p.id, p);
  const shown = ids.flatMap((id) => {
    const p = known.get(id);
    return p ? [{ id, ...p }] : [];
  });
  const add = (p: ProductListItem | null) => {
    if (!p) return;
    setPicking(null);
    setAdded((a) => [...a, p]);
    if (!ids.includes(p.id)) onChange([...ids, p.id]);
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium text-fg">Don&apos;t ask about these products</p>
      <p className="text-sm text-fg-muted">
        Orders with only these products get no review request. You can still send one from an order.
      </p>
      {shown.length > 0 && (
        <ul aria-label="Products without review requests" className="flex flex-col gap-1.5">
          {shown.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-lg border border-border p-2">
              <Thumb url={p.thumbnail_url} />
              <span className="min-w-0 flex-1 truncate text-sm text-fg">{p.title}</span>
              <IconButton
                label={`Ask about ${p.title} again`}
                icon={<X />}
                onClick={() => onChange(ids.filter((x) => x !== p.id))}
              />
            </li>
          ))}
        </ul>
      )}
      {ids.length < 200 && <ProductPicker label="Add a product" value={picking} onChange={add} />}
    </div>
  );
}
