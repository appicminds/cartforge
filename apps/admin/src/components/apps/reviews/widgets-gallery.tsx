"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { CheckCircle2, ExternalLink } from "lucide-react";
import { PERMISSIONS } from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { useStorefrontBase } from "@/lib/online-store";
import { useAddReviewWidget, useReviewWidgets } from "@/lib/reviews";
import { useSession } from "@/lib/session";
import { Stars } from "./stars";

/** Sample reviews for the previews (never shown on the storefront). */
const SAMPLE = [
  { name: "Ayesha K.", rating: 5, text: "Lovely quality and it came fast." },
  { name: "Bilal R.", rating: 4, text: "Fits well. Would buy again." },
  { name: "Sara M.", rating: 5, text: "Exactly like the pictures." },
];

const WIDGETS: {
  key: string;
  name: string;
  line: string;
  where: string;
  added: string;
  preview: ReactNode;
}[] = [
  {
    key: "product_reviews",
    name: "Product reviews",
    line: "The product's reviews with stars, photos, sorting, Helpful and Report.",
    where: "Product pages",
    added: "Added to your product pages",
    preview: (
      <div className="flex gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-xl font-semibold">4.7</span>
          <Stars rating={4.7} />
        </div>
        <div className="flex flex-1 flex-col gap-1">
          {[80, 14, 4, 1, 1].map((w, i) => (
            <span key={i} className="h-1.5 rounded-full bg-border">
              <span className="block h-full rounded-full bg-rating" style={{ width: `${w}%` }} />
            </span>
          ))}
        </div>
      </div>
    ),
  },
  {
    key: "rating",
    name: "Star rating",
    line: "Stars and the number of reviews under the product's title.",
    where: "Product pages",
    added: "Added to your product pages",
    preview: (
      <div className="flex flex-col gap-1">
        <span className="text-sm font-semibold">Linen shirt</span>
        <span className="flex items-center gap-2 text-xs text-fg-muted">
          <Stars rating={4.5} /> 54 reviews
        </span>
      </div>
    ),
  },
  {
    key: "review_highlights",
    name: "Review highlights",
    line: "Short quotes you pick from reviews, next to the buy button. Add them from a review's menu.",
    where: "Product pages",
    added: "Added above the buy button on your product pages",
    preview: (
      <div className="flex flex-col gap-1.5">
        {SAMPLE.slice(0, 2).map((r) => (
          <span key={r.name} className="border-l-2 border-border pl-2 text-[11px]">
            “{r.text}” <span className="text-fg-muted">– {r.name}</span>
          </span>
        ))}
      </div>
    ),
  },
  {
    key: "reviews_carousel",
    name: "Reviews carousel",
    line: "Your best reviews in a row. Choose cards, photos, videos or one at a time.",
    where: "Home page",
    added: "Added to the end of your home page",
    preview: (
      <div className="grid grid-cols-3 gap-2">
        {SAMPLE.map((r) => (
          <div key={r.name} className="flex flex-col gap-1 rounded border border-border p-2">
            <Stars rating={r.rating} />
            <span className="line-clamp-2 text-[11px]">{r.text}</span>
            <span className="text-[10px] font-semibold">{r.name}</span>
          </div>
        ))}
      </div>
    ),
  },
  {
    key: "reviews_photos",
    name: "Customer photos",
    line: "Photos and videos from reviews. Each one opens its review.",
    where: "Home page",
    added: "Added to the end of your home page",
    preview: (
      <div className="grid grid-cols-4 gap-1.5">
        {["bg-amber-200", "bg-sky-200", "bg-rose-200", "bg-emerald-200"].map((c) => (
          <span key={c} className={`aspect-square rounded ${c}`} />
        ))}
      </div>
    ),
  },
  {
    key: "reviews_badge",
    name: "Rating badge",
    line: "Your store's average and number of reviews, in three styles.",
    where: "Home page",
    added: "Added to the end of your home page",
    preview: (
      <span className="inline-flex items-center gap-2 text-xs">
        <Stars rating={4.8} /> <b>4.8</b> out of 5 · <b>Excellent</b> · 120 reviews
      </span>
    ),
  },
  {
    key: "reviews_popup",
    name: "Review popup",
    line: "A small review that comes in at a corner after a few seconds.",
    where: "Every page",
    added: "Added to every page (in the footer)",
    preview: (
      <div className="relative h-16 rounded border border-dashed border-border">
        <div className="absolute bottom-1.5 left-1.5 flex w-40 flex-col gap-0.5 rounded border border-border bg-surface p-1.5 shadow-card">
          <Stars rating={5} />
          <span className="truncate text-[10px]">“{SAMPLE[0]!.text}”</span>
        </div>
      </div>
    ),
  },
  {
    key: "all_reviews",
    name: "All reviews page",
    line: "One page with every review in your store, its rating and photos.",
    where: "Its own page",
    added: "Your Reviews page is ready",
    preview: (
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold">What our customers say</span>
        {SAMPLE.slice(0, 2).map((r) => (
          <span key={r.name} className="flex items-center gap-2 text-[11px]">
            <Stars rating={r.rating} /> {r.text}
          </span>
        ))}
      </div>
    ),
  },
];

/**
 * Settings → Look → Widgets: what each review widget looks like (with sample reviews), and
 * "Add to theme". Widgets take the theme's colours and fonts; their "What to show" settings
 * are in the theme editor.
 */
export function ReviewsWidgetsGallery() {
  const q = useReviewWidgets();
  const add = useAddReviewWidget();
  const toast = useToast();
  const store = useStorefrontBase();
  const { can } = useSession();
  const canAdd = can(PERMISSIONS.THEMES_WRITE);
  const view = q.data;
  const added = new Map(view?.widgets.map((w) => [w.key, w.added]));
  const editor = view?.theme ? `/admin/online-store/themes/${view.theme.id}/editor` : null;

  const onAdd = (w: (typeof WIDGETS)[number]) =>
    add.mutate(w.key, {
      onSuccess: () => toast.success(w.added),
      onError: (e) =>
        toast.error(
          e instanceof ApiError ? e.message : "This widget couldn't be added. Try again.",
        ),
    });

  return (
    <Card>
      <CardHeader
        title="Widgets"
        description="Ways to show reviews around your store. They use your theme's colours and fonts. To change what one shows, open it in the theme editor."
        actions={
          editor && (
            <Button asChild variant="secondary" size="sm">
              <Link href={editor}>Open the theme editor</Link>
            </Button>
          )
        }
      />
      <CardBody className="flex flex-col gap-4 pt-0">
        {q.isLoading && <Skeleton className="h-60 w-full" />}
        {q.isError && (
          <Alert tone="danger">The widgets couldn't be loaded. Refresh to try again.</Alert>
        )}
        {view && !view.theme && (
          <Alert tone="warning" title="Your store has no published theme yet">
            Publish a theme in{" "}
            <Link href="/admin/online-store" className="underline">
              Online store
            </Link>
            , then add widgets here.
          </Alert>
        )}
        {view && (
          <ul aria-label="Review widgets" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {WIDGETS.map((w) => {
              const on = added.get(w.key) === true;
              const busy = add.isPending && add.variables === w.key;
              return (
                <li
                  key={w.key}
                  aria-label={w.name}
                  className="flex flex-col overflow-hidden rounded-lg border border-border"
                >
                  <div aria-hidden className="bg-surface-sunken p-4">
                    <div className="rounded-md bg-surface p-3 shadow-card">{w.preview}</div>
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">{w.name}</h3>
                      {on && (
                        <Badge tone="success">
                          <CheckCircle2 aria-hidden className="size-3" /> On your theme
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm text-fg-muted">{w.line}</p>
                    <p className="text-xs text-fg-muted">Shows on: {w.where}</p>
                    <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                      {!on && view.theme && canAdd && (
                        <Button
                          size="sm"
                          disabled={busy}
                          aria-label={`${busy ? "Adding" : "Add to theme"}: ${w.name}`}
                          onClick={() => onAdd(w)}
                        >
                          {busy ? "Adding…" : "Add to theme"}
                        </Button>
                      )}
                      {on && w.key === "all_reviews" && view.page && store && (
                        <Button asChild size="sm" variant="secondary">
                          <a
                            href={`${store}/pages/${view.page.handle}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            View the page <ExternalLink aria-hidden className="size-3.5" />
                          </a>
                        </Button>
                      )}
                      {on && editor && (
                        <Button asChild size="sm" variant="ghost">
                          <Link href={editor} aria-label={`Change what it shows: ${w.name}`}>
                            Change what it shows
                          </Link>
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
