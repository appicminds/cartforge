"use client";

import { useEffect, useState } from "react";
import { PERMISSIONS, type StoreAppDetail } from "@cartforge/types";
import type { ReviewsSettings } from "@cartforge/validation";
import { Button, Card, CardBody, CardHeader, Field, Input, Select, useToast } from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { ApiError } from "@/lib/api-client";
import { useAppAction } from "@/lib/apps";
import { useSession } from "@/lib/session";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";

const DAY_FIELDS = [
  "request_delay_days",
  "request_after_shipped_days",
  "reminder_delay_days",
] as const;
type DayField = (typeof DAY_FIELDS)[number];
/** Day counts are typed as text so a field can be cleared while editing. */
type Draft = Omit<ReviewsSettings, DayField> & Record<DayField, string>;

const toDraft = (s: ReviewsSettings): Draft => ({
  ...s,
  request_delay_days: String(s.request_delay_days),
  request_after_shipped_days: String(s.request_after_shipped_days),
  reminder_delay_days: String(s.reminder_delay_days),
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
  const [saved, setSaved] = useState(app.settings as ReviewsSettings);
  const [d, setD] = useState<Draft>(() => toDraft(saved));
  useEffect(() => setD(toDraft(saved)), [saved]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const dirty = JSON.stringify(d) !== JSON.stringify(toDraft(saved));
  useUnsavedChangesGuard(dirty);

  const local: Partial<Record<DayField, string>> = {};
  const max: Record<DayField, number> = {
    request_delay_days: 60,
    request_after_shipped_days: 60,
    reminder_delay_days: 30,
  };
  for (const f of DAY_FIELDS) {
    const n = Number(d[f]);
    if (!/^\d+$/.test(d[f].trim()) || n < 1 || n > max[f])
      local[f] = `Enter a number of days from 1 to ${max[f]}`;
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
    const next: ReviewsSettings = {
      ...d,
      request_delay_days: Number(d.request_delay_days),
      request_after_shipped_days: Number(d.request_after_shipped_days),
      reminder_delay_days: Number(d.reminder_delay_days),
    };
    const body = Object.fromEntries(
      Object.entries(next).filter(([k, v]) => saved[k as keyof ReviewsSettings] !== v),
    );
    action.mutate(
      { kind: "settings", key: app.key, body },
      {
        onSuccess: (a) => {
          setSaved(a.settings as ReviewsSettings);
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

  const days = (k: DayField, label: string, hint: string) => (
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
              hint="Reviews from this button aren't marked as verified buyer."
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
