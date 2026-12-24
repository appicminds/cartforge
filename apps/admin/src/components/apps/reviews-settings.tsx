"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { PERMISSIONS, type StoreAppDetail } from "@cartforge/types";
import {
  minorToDecimalString,
  parseMoneyToMinor,
  type ReviewsSettings,
} from "@cartforge/validation";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Select,
  Textarea,
  useToast,
} from "@cartforge/ui";
import {
  ExcludedProducts,
  FEED_PREFIX,
  GoogleFeedCard,
} from "@/components/apps/reviews/collecting-extras";
import { ExtraQuestions } from "@/components/apps/reviews/extra-questions";
import { UsageMeter } from "@/components/apps/reviews/usage-meter";
import { Toggle } from "@/components/toggle";
import { ApiError, apiRequest } from "@/lib/api-client";
import { useAppAction } from "@/lib/apps";
import { formatDate } from "@/lib/format";
import { useRefreshReviews } from "@/lib/reviews";
import { useSession } from "@/lib/session";
import { useStoreSettings } from "@/lib/store";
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
/** Numbers, the fixed amount and the word list are typed as text while editing. */
type Draft = Omit<ReviewsSettings, DayField | "thank_you_fixed_minor" | "blocked_words"> &
  Record<DayField, string> & { thank_you_fixed: string; blocked_words: string };

const toDraft = (s: ReviewsSettings, currency: string): Draft => {
  const { thank_you_fixed_minor, blocked_words, ...rest } = s;
  return {
    ...rest,
    ...(Object.fromEntries(NUMBER_FIELDS.map((k) => [k, String(s[k])])) as Record<
      DayField,
      string
    >),
    thank_you_fixed: minorToDecimalString(thank_you_fixed_minor, currency),
    blocked_words: blocked_words.join(", "),
  };
};

/** "word, other word" or one per line → a clean, de-duplicated list. */
const parseWords = (t: string) => [
  ...new Set(
    t
      .split(/[,\n]/)
      .map((w) => w.trim())
      .filter(Boolean),
  ),
];

const AUTO_PUBLISH = [
  { value: 0, label: "Don't publish automatically, I'll approve each review" },
  { value: 5, label: "5 stars only" },
  { value: 4, label: "4 stars and up" },
  { value: 3, label: "3 stars and up" },
  { value: 1, label: "Every review" },
];

/** Apps → Reviews → Settings → Collecting (docs/APPS.md §6.2). */
export function ReviewsSettingsForm({ app }: { app: StoreAppDetail }) {
  const currency = useStoreSettings().data?.currency;
  if (!currency) return null;
  return <CollectingForm app={app} currency={currency} />;
}

function CollectingForm({ app, currency }: { app: StoreAppDetail; currency: string }) {
  const toast = useToast();
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.APPS_MANAGE);
  const action = useAppAction();
  const refresh = useRefreshReviews();
  const [saved, setSaved] = useState(app.settings as ReviewsSettings);
  const [d, setD] = useState<Draft>(() => toDraft(saved, currency));
  useEffect(() => setD(toDraft(saved, currency)), [saved, currency]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const dirty = JSON.stringify(d) !== JSON.stringify(toDraft(saved, currency));
  useUnsavedChangesGuard(dirty);

  const local: Partial<
    Record<DayField | "thank_you_fixed" | "blocked_words" | "google_feed_id_prefix", string>
  > = {};
  const fixedMinor = parseMoneyToMinor(d.thank_you_fixed, currency);
  if (d.thank_you_enabled && d.thank_you_type === "fixed" && (!fixedMinor || fixedMinor < 1))
    local.thank_you_fixed = "Enter an amount, like 500";
  const words = parseWords(d.blocked_words);
  if (words.length > 100) local.blocked_words = "Add up to 100 words";
  else if (words.some((w) => w.length > 40))
    local.blocked_words = "Each word can be up to 40 characters";
  if (d.google_feed_enabled && !FEED_PREFIX.test(d.google_feed_id_prefix.trim()))
    local.google_feed_id_prefix = "Use letters, numbers, _ - . or : only";
  for (const f of NUMBER_FIELDS) {
    if (f.startsWith("thank_you_") && !d.thank_you_enabled) continue;
    if (f === "thank_you_percent" && d.thank_you_type === "fixed") continue;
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
    const { thank_you_fixed: _fixed, blocked_words: _words, ...rest } = d;
    const next = {
      ...rest,
      ...Object.fromEntries(
        NUMBER_FIELDS.map((k) => [k, /^\d+$/.test(d[k].trim()) ? Number(d[k]) : saved[k]]),
      ),
      thank_you_fixed_minor:
        fixedMinor && fixedMinor > 0 ? fixedMinor : saved.thank_you_fixed_minor,
      blocked_words: words,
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
      <UsageMeter />
      <fieldset disabled={!canEdit} className="flex flex-col gap-6">
        <legend className="sr-only">Collecting reviews</legend>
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
            <div className="sm:col-span-2">
              <Toggle
                label="Send one reminder"
                description="Only to customers who haven't written a review yet. It also asks for a photo. Reminders don't count toward your monthly emails."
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
            <Field
              label="“Ask a question” on product pages"
              hint="Questions show on the product page once you answer them, and the shopper gets your answer by email."
            >
              {({ id, describedBy }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={d.questions_form}
                  onChange={(ev) =>
                    set("questions_form", ev.target.value as ReviewsSettings["questions_form"])
                  }
                >
                  <option value="off">Off</option>
                  <option value="customers">Signed-in customers</option>
                  <option value="anyone">Anyone</option>
                </Select>
              )}
            </Field>
          </CardBody>
        </Card>

        <Card id="thank-you" className="scroll-mt-24">
          <CardHeader
            title="Reward for photos and videos"
            description="When a review with photos or a video is published, its writer gets a one-use code for their next order by email. It never depends on the rating."
          />
          <CardBody className="flex flex-col gap-4">
            <Toggle
              label="Send a thank-you code"
              description="Each code is a discount you'll find under Discounts. One per customer every 30 days."
              checked={d.thank_you_enabled}
              onChange={(v) => set("thank_you_enabled", v)}
            />
            {d.thank_you_enabled && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Discount">
                    {({ id }) => (
                      <Select
                        id={id}
                        value={d.thank_you_type}
                        onChange={(ev) =>
                          set(
                            "thank_you_type",
                            ev.target.value as ReviewsSettings["thank_you_type"],
                          )
                        }
                      >
                        <option value="percent">Percentage off</option>
                        <option value="fixed">Fixed amount off</option>
                      </Select>
                    )}
                  </Field>
                  {d.thank_you_type === "percent" ? (
                    days("thank_you_percent", "Percent off", "Off the whole next order.")
                  ) : (
                    <Field
                      label={`Amount off (${currency})`}
                      hint="Off the whole next order."
                      error={e.thank_you_fixed}
                    >
                      {({ id, describedBy, invalid }) => (
                        <Input
                          id={id}
                          inputMode="decimal"
                          aria-describedby={describedBy}
                          invalid={invalid}
                          value={d.thank_you_fixed}
                          onChange={(ev) => set("thank_you_fixed", ev.target.value)}
                          className="max-w-32"
                        />
                      )}
                    </Field>
                  )}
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

        <ExtraQuestions canEdit={canEdit} />

        <GoogleFeedCard
          value={d}
          onChange={(v) => setD((x) => ({ ...x, ...v }))}
          error={e.google_feed_id_prefix}
        />

        <details className="group rounded-xl border border-border bg-surface shadow-card">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
            More options
            <ChevronDown
              aria-hidden
              className="size-4 text-fg-muted transition group-open:rotate-180"
            />
          </summary>
          <div className="flex flex-col gap-5 border-t border-border px-5 py-4">
            {days(
              "request_after_shipped_days",
              "Days after shipping",
              "Used when an order is never marked as delivered.",
            )}
            <Field
              label="Hold reviews with these words"
              hint="Separate words with commas. Reviews that use one wait for your approval, whatever the rating."
              error={e.blocked_words}
            >
              {({ id, describedBy, invalid }) => (
                <Textarea
                  id={id}
                  rows={3}
                  aria-describedby={describedBy}
                  aria-invalid={invalid || undefined}
                  value={d.blocked_words}
                  onChange={(ev) => set("blocked_words", ev.target.value)}
                  placeholder="e.g. a competitor's name"
                />
              )}
            </Field>
            <ExcludedProducts
              ids={d.request_excluded_product_ids}
              onChange={(ids) => set("request_excluded_product_ids", ids)}
            />
            <PastCustomers askedAt={saved.past_orders_asked_at} onDone={setSaved} />
          </div>
        </details>
      </fieldset>

      {canEdit && dirty && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur lg:pl-[calc(var(--cf-sidebar-width)+1rem)]">
          <div className="mx-auto flex max-w-(--cf-content-max) items-center justify-between gap-3">
            <p className="text-sm text-fg-muted">Unsaved changes</p>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setD(toDraft(saved, currency))}>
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

/** Ask past customers for reviews, once (counts toward the monthly emails). */
function PastCustomers({
  askedAt,
  onDone,
}: {
  askedAt: string | null;
  onDone: (s: ReviewsSettings) => void;
}) {
  const toast = useToast();
  const { store } = useSession();
  const refresh = useRefreshReviews();
  const [days, setDays] = useState<30 | 60 | 90>(30);
  const [busy, setBusy] = useState(false);
  if (askedAt)
    return (
      <p className="text-sm text-fg-muted">
        You asked your past customers for reviews on {formatDate(askedAt)}.
      </p>
    );
  const ask = async () => {
    setBusy(true);
    try {
      const r = await apiRequest<{ data: { scheduled: number } }>("/reviews/requests/past-orders", {
        storeId: store?.store_id,
        method: "POST",
        body: { days },
      });
      const app = await apiRequest<{ data: StoreAppDetail }>("/apps/reviews", {
        storeId: store?.store_id,
      });
      onDone(app.data.settings as ReviewsSettings);
      refresh();
      toast.success(
        r.data.scheduled
          ? `${r.data.scheduled} review request${r.data.scheduled === 1 ? "" : "s"} will go out shortly`
          : "No past orders to ask about",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't ask past customers");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium text-fg">Ask past customers</p>
      <p className="text-sm text-fg-muted">
        Send a review request for orders shipped before you added the app. You can do this once.
        They count toward your monthly emails; any over the limit go out next month.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Orders shipped in the last"
          value={days}
          onChange={(e) => setDays(Number(e.target.value) as 30 | 60 | 90)}
          className="w-48"
        >
          <option value={30}>Last 30 days</option>
          <option value={60}>Last 60 days</option>
          <option value={90}>Last 90 days</option>
        </Select>
        <Button variant="secondary" size="sm" disabled={busy} onClick={ask}>
          {busy ? "Asking…" : "Ask for reviews"}
        </Button>
      </div>
    </div>
  );
}
