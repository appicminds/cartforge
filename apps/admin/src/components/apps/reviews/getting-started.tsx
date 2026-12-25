"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Circle, MinusCircle } from "lucide-react";
import { PERMISSIONS, type ReviewsDashboard, type StoreAppDetail } from "@cartforge/types";
import { Button, Card, cn, useToast } from "@cartforge/ui";
import { useApp, useAppAction } from "@/lib/apps";
import { useRefreshReviews } from "@/lib/reviews";
import { useSession } from "@/lib/session";

/** Where each step is done. */
const STEP_LINKS: Record<string, { href: string; hint: string }> = {
  branding: {
    href: "/admin/apps/reviews/settings/look",
    hint: "Keep your theme's colours or pick your own for stars and email buttons.",
  },
  requests: {
    href: "/admin/apps/reviews/settings",
    hint: "When customers are asked for a review, and whether they get a reminder.",
  },
  product_page: {
    href: "/admin/online-store",
    hint: "Add the Product reviews section to your product page in the theme editor.",
  },
  photo_discount: {
    href: "/admin/apps/reviews/settings#thank-you",
    hint: "A one-use code for customers who add photos. More photo reviews sell more.",
  },
  import: {
    href: "/admin/apps/reviews/reviews",
    hint: "Moving from another platform? Import its reviews with a CSV file.",
  },
};

/** Dashboard → Getting started: the setup checklist with its progress. */
export function GettingStarted({ setup }: { setup: ReviewsDashboard["setup"] }) {
  const refresh = useRefreshReviews();
  return (
    <SetupChecklist
      appKey="reviews"
      steps={setup.steps}
      links={STEP_LINKS}
      intro="A few steps to get the most out of Reviews."
      doneText="You're all set. Reviews will keep coming in on their own."
      onSaved={refresh}
    />
  );
}

export interface ChecklistStep {
  key: string;
  label: string;
  optional: boolean;
  state: "todo" | "done" | "skipped";
}

/**
 * The Getting started card every app's Dashboard shows (same steps, Skip and Hide). The
 * app's settings keep `setup_skipped` and `setup_hidden`.
 */
export function SetupChecklist({
  appKey,
  steps,
  links,
  intro,
  doneText,
  onSaved,
}: {
  appKey: string;
  steps: ChecklistStep[];
  links: Record<string, { href: string; hint: string }>;
  intro: string;
  doneText: string;
  onSaved: () => void;
}) {
  const { can } = useSession();
  const toast = useToast();
  const app = useApp(appKey).data as StoreAppDetail | undefined;
  const action = useAppAction();
  const [open, setOpen] = useState(true);
  const listId = useId();
  const canEdit = can(PERMISSIONS.APPS_MANAGE);

  const finished = steps.filter((s) => s.state !== "todo").length;
  const total = steps.length;
  const pct = Math.round((finished / total) * 100);

  const save = (body: Record<string, unknown>, done: string) =>
    action.mutate(
      { kind: "settings", key: appKey, body },
      {
        onSuccess: () => {
          onSaved();
          toast.success(done);
        },
        onError: (e) => toast.error(e.message),
      },
    );
  const skip = (key: string) => {
    const skipped = (
      ((app?.settings as { setup_skipped?: string[] } | null)?.setup_skipped ?? []) as string[]
    ).filter((k) => k !== key);
    save({ setup_skipped: [...skipped, key] }, "Step skipped");
  };
  return (
    <Card>
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-fg">Getting started</h3>
            <p className="mt-0.5 text-xs text-fg-muted">{finished === total ? doneText : intro}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            {canEdit && (
              <Button
                size="sm"
                variant="ghost"
                disabled={action.isPending}
                onClick={() => save({ setup_hidden: true }, "Checklist hidden")}
              >
                Hide
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={open}
              aria-controls={listId}
              onClick={() => setOpen((o) => !o)}
            >
              <ChevronDown
                aria-hidden
                className={cn("size-4 transition-transform", !open && "-rotate-90")}
              />
              <span className="sr-only">{open ? "Collapse checklist" : "Expand checklist"}</span>
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold tabular-nums text-fg">{pct}%</span>
          <span
            role="progressbar"
            aria-label="Setup progress"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={finished}
            aria-valuetext={`${finished} of ${total} steps done`}
            className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken"
          >
            <span
              className="block h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${pct}%` }}
            />
          </span>
        </div>

        <ol id={listId} hidden={!open} className="flex flex-col gap-2">
          {steps.map((s) => {
            const link = links[s.key] ?? { href: "#", hint: "" };
            const Icon =
              s.state === "done" ? CheckCircle2 : s.state === "skipped" ? MinusCircle : Circle;
            return (
              <li
                key={s.key}
                className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5"
              >
                <Icon
                  aria-hidden
                  className={cn(
                    "size-5 shrink-0",
                    s.state === "done" ? "text-success" : "text-fg-subtle",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <Link
                    href={link.href}
                    className={cn(
                      "text-sm font-medium hover:underline",
                      s.state === "todo" ? "text-fg" : "text-fg-muted",
                    )}
                  >
                    {s.label}
                    <span className="sr-only">
                      {s.state === "done" ? " (done)" : s.state === "skipped" ? " (skipped)" : ""}
                    </span>
                  </Link>
                  {s.state === "todo" && link.hint && (
                    <p className="text-xs text-fg-muted">{link.hint}</p>
                  )}
                </div>
                {s.state === "todo" && s.optional && canEdit && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={action.isPending}
                    aria-label={`Skip: ${s.label}`}
                    onClick={() => skip(s.key)}
                  >
                    Skip
                  </Button>
                )}
                <ChevronRight aria-hidden className="size-4 shrink-0 text-fg-subtle" />
              </li>
            );
          })}
        </ol>
      </div>
    </Card>
  );
}

/** After "Hide": brings the checklist back while steps are left. */
export function ShowGettingStarted({
  appKey = "reviews",
  onSaved,
}: { appKey?: string; onSaved?: () => void } = {}) {
  const { can } = useSession();
  const toast = useToast();
  const action = useAppAction();
  const reviewsRefresh = useRefreshReviews();
  const refresh = onSaved ?? reviewsRefresh;
  if (!can(PERMISSIONS.APPS_MANAGE)) return null;
  return (
    <Button
      size="sm"
      variant="link"
      className="self-start px-0"
      disabled={action.isPending}
      onClick={() =>
        action.mutate(
          { kind: "settings", key: appKey, body: { setup_hidden: false } },
          { onSuccess: refresh, onError: (e) => toast.error(e.message) },
        )
      }
    >
      Show the getting-started checklist
    </Button>
  );
}
