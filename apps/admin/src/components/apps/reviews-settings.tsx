"use client";

import { useEffect, useState } from "react";
import { PERMISSIONS, type StoreAppDetail } from "@cartforge/types";
import type { ReviewsSettings } from "@cartforge/validation";
import { Button, Card, CardBody, CardHeader, Field, Input, Select, useToast } from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { ApiError } from "@/lib/api-client";
import { useAppAction } from "@/lib/apps";
import { useRefreshReviews } from "@/lib/reviews";
import { useSession } from "@/lib/session";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";

/** Number fields and their allowed range (the same as the API's). */
const NUMBERS = {
  request_delay_days: [1, 60],
  request_after_shipped_days: [1, 60],
  reminder_delay_days: [1, 30],
  thank_you_percent: [1, 90],
  thank_you_valid_days: [1, 365],
} as const;
type DayField = keyof typeof NUMBERS;
const NUMBER_FIELDS = Object.keys(NUMBERS) as DayField[];
/** Numbers are typed as text so a field can be cleared while editing. */
type Draft = Omit<ReviewsSettings, DayField> & Record<DayField, string>;

const toDraft = (s: ReviewsSettings): Draft => ({
  ...s,
  ...(Object.fromEntries(NUMBER_FIELDS.map((k) => [k, String(s[k])])) as Record<DayField, string>),
});

const AUTO_PUBLISH = [
  { value: 0, label: "Don't publish automatically, I'll approve each review" },
  { value: 5, label: "5 stars only" },
  { value: 4, label: "4 stars and up" },
  { value: 3, label: "3 stars and up" },
  { value: 1, label: "Every review" },
];

/** Apps → Reviews → Settings. */
export function ReviewsSettingsForm({ app }: { app: StoreAppDetail }) {
  const toast = useToast();
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.APPS_MANAGE);
  const action = useAppAction();
  const refresh = useRefreshReviews();
  const [saved, setSaved] = useState(app.settings as ReviewsSettings);
  const [d, setD] = useState<Draft>(() => toDraft(saved));
  useEffect(() => setD(toDraft(saved)), [saved]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const dirty = JSON.stringify(d) !== JSON.stringify(toDraft(saved));
  useUnsavedChangesGuard(dirty);

  const local: Partial<Record<DayField, string>> = {};
  for (const f of NUMBER_FIELDS) {
    if (f.startsWith("thank_you_") && !d.thank_you_enabled) continue;
    const [lo, hi] = NUMBERS[f];
    const n = Number(d[f]);
    if (!/^\d+$/.test(d[f].trim()) || n < lo || n > hi)
      local[f] =
        f === "thank_you_percent"
          ? `Enter a percentage from ${lo} to ${hi}`
          : `Enter a number of days from ${lo} to ${hi}`;
  }
  const server: Record<string, string> = {};
  if (action.error instanceof ApiError)
    for (const f of action.error.fields) server[f.path] ??= f.message;
  const e: Record<string, string | undefined> = { ...server, ...local };

  const submit = () => {
    if (Object.keys(local).length) {
      toast.error("Check the highlighted fields.");
      return;
    }
    const next = {
      ...d,
      ...Object.fromEntries(
        NUMBER_FIELDS.map((k) => [k, /^\d+$/.test(d[k].trim()) ? Number(d[k]) : saved[k]]),
      ),
    } as unknown as ReviewsSettings;
    const body: Partial<ReviewsSettings> = Object.fromEntries(
      Object.entries(next).filter(
        ([k, v]) => JSON.stringify(saved[k as keyof ReviewsSettings]) !== JSON.stringify(v),
      ),
    );
    // Saving here ticks "Check when review requests go out" on the Dashboard.
    if (!saved.setup_done.includes("requests")) body.setup_done = [...saved.setup_done, "requests"];
    action.mutate(
      { kind: "settings", key: app.key, body },
      {
        onSuccess: (a) => {
          setSaved(a.settings as ReviewsSettings);
          refresh();
          toast.success("Settings saved");
        },
        onError: (err) =>
          toast.error(
            err instanceof ApiError && err.fields.length
              ? "Check the highlighted fields."
              : err.message,
          ),
      },
    );
  };

  const days = (k: DayField, label: string, hint?: string) => (
    <Field label={label} hint={hint} error={e[k]}>
      {({ id, describedBy, invalid }) => (
        <Input
          id={id}
          inputMode="numeric"
          aria-describedby={describedBy}
          invalid={invalid}
          value={d[k]}
          onChange={(ev) => set(k, ev.target.value)}
          className="max-w-32"
        />
      )}
    </Field>
  );

  return (
    <div className="flex flex-col gap-6 pb-20">
      <fieldset disabled={!canEdit} className="flex flex-col gap-6">
        <legend className="sr-only">Reviews settings</legend>
        <Card>
          <CardHeader
            title="Review requests"
            description="Customers get one email per order asking them to review what they bought."
          />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            {days(
              "request_delay_days",
              "Days after delivery",
              "When the order is marked as delivered.",
            )}
            {days(
              "request_after_shipped_days",
              "Days after shipping",
              "Used when an order is never marked as delivered.",
            )}
            <div className="sm:col-span-2">
              <Toggle
                label="Send one reminder"
                description="Only to customers who haven't written a review yet."
                checked={d.reminder_enabled}
                onChange={(v) => set("reminder_enabled", v)}
              />
            </div>
            {d.reminder_enabled &&
              days(
                "reminder_delay_days",
                "Days after the first email",
                "When the reminder is sent.",
              )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Publishing"
            description="Reviews that aren't published automatically wait for you under Pending."
          />
          <CardBody className="flex flex-col gap-4">
            <Field label="Publish automatically">
              {({ id }) => (
                <Select
                  id={id}
                  value={d.auto_publish_min_rating}
                  onChange={(ev) => set("auto_publish_min_rating", Number(ev.target.value))}
                >
                  {AUTO_PUBLISH.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              label="“Write a review” button on product pages"
              hint="Signed-in customers who bought the product are marked as verified buyer. Reviews with links or bad language always wait for you."
            >
              {({ id, describedBy }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={d.storefront_form}
                  onChange={(ev) =>
                    set("storefront_form", ev.target.value as ReviewsSettings["storefront_form"])
                  }
                >
                  <option value="off">Off: only customers emailed after an order</option>
                  <option value="customers">Signed-in customers</option>
                  <option value="anyone">Anyone</option>
                </Select>
              )}
            </Field>
          </CardBody>
        </Card>

        <Card id="thank-you" className="scroll-mt-24">
          <CardHeader
            title="Thank-you discount"
            description="After a review with photos is published, its writer gets a one-use code for their next order by email. It never depends on the rating."
          />
          <CardBody className="flex flex-col gap-4">
            <Toggle
              label="Send a thank-you code for photo reviews"
              description="Each code is a discount you'll find under Discounts. One per customer every 30 days."
              checked={d.thank_you_enabled}
              onChange={(v) => set("thank_you_enabled", v)}
            />
            {d.thank_you_enabled && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  {days("thank_you_percent", "Percent off", "Off the whole next order.")}
                  {days("thank_you_valid_days", "Days the code works")}
                </div>
                <Toggle
                  label="Only for verified buyers"
                  description="Reviews from the product page by people who didn't buy here don't get a code."
                  checked={d.thank_you_verified_only}
                  onChange={(v) => set("thank_you_verified_only", v)}
                />
              </>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Notifications" />
          <CardBody>
            <Toggle
              label="Daily email about new reviews"
              description="Sent to the store's contact email on days with new reviews."
              checked={d.new_review_digest}
              onChange={(v) => set("new_review_digest", v)}
            />
          </CardBody>
        </Card>
      </fieldset>

      {canEdit && dirty && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur lg:pl-[calc(var(--cf-sidebar-width)+1rem)]">
          <div className="mx-auto flex max-w-(--cf-content-max) items-center justify-between gap-3">
            <p className="text-sm text-fg-muted">Unsaved changes</p>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setD(toDraft(saved))}>
                Discard
              </Button>
              <Button onClick={submit} disabled={action.isPending}>
                {action.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
