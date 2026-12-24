"use client";

import Link from "next/link";
import { CheckCircle2, ExternalLink } from "lucide-react";
import type { ReviewsSettings } from "@cartforge/validation";
import { Button, Card, CardBody } from "@cartforge/ui";
import { useApp } from "@/lib/apps";
import { useStorefrontBase } from "@/lib/online-store";
import { useReviewUsage } from "@/lib/reviews";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Shown once, right after installing (docs/APPS.md §6): what is already on and where
 * reviews show. No wizard: everything here already works, and the checklist follows.
 */
export function ReviewsOn({ onDone }: { onDone: () => void }) {
  const s = useApp("reviews").data?.settings as ReviewsSettings | null | undefined;
  const usage = useReviewUsage().data;
  const store = useStorefrontBase();
  if (!s) return null;

  const items = [
    "Star ratings show on your product pages and product cards. Your theme's fonts and colours are used.",
    `Customers get an email asking for a review ${plural(s.request_delay_days, "day")} after their order is delivered${
      s.reminder_enabled
        ? `, and one reminder ${plural(s.reminder_delay_days, "day")} later if they haven't replied`
        : ""
    }.`,
    s.auto_publish_min_rating <= 1
      ? "New reviews go live on their own."
      : `Reviews with ${s.auto_publish_min_rating} stars or more go live on their own. Lower ones wait for you to approve them.`,
    ...(usage
      ? [`Your plan sends up to ${usage.limit.toLocaleString()} review emails a month.`]
      : []),
  ];

  return (
    <Card>
      <CardBody className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <CheckCircle2 aria-hidden className="mt-0.5 size-6 shrink-0 text-success" />
          <div>
            <h2 className="text-lg font-semibold text-fg">Reviews are on</h2>
            <p className="text-sm text-fg-muted">
              There's nothing to set up. Here's what is already working:
            </p>
          </div>
        </div>
        <ul className="flex list-disc flex-col gap-1.5 pl-12 text-sm text-fg">
          {items.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        {s.storefront_form === "off" && (
          <p className="pl-9 text-sm text-fg-muted">
            Shoppers can also write a review on the product page once you turn that on in{" "}
            <Link href="/admin/apps/reviews/settings" className="text-primary underline">
              Settings
            </Link>
            .
          </p>
        )}
        <div className="flex flex-wrap gap-3 pl-9">
          <Button onClick={onDone}>Got it</Button>
          {store && (
            <Button variant="secondary" asChild>
              <a href={store} target="_blank" rel="noreferrer">
                View your store <ExternalLink aria-hidden className="size-4" />
              </a>
            </Button>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
