"use client";

import { useId, useState } from "react";
import { Circle, Heart, PawPrint, Star, type LucideIcon } from "lucide-react";
import {
  PERMISSIONS,
  reviewerName,
  type ReviewDateFormat,
  type ReviewNameFormat,
  type ReviewStarIcon,
  type StoreAppDetail,
} from "@cartforge/types";
import { textOn } from "@cartforge/theme-engine";
import type { ReviewsSettings } from "@cartforge/validation";
import { Button, Card, CardBody, CardHeader, Field, Input, Select, useToast } from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { useAppAction } from "@/lib/apps";
import { useRefreshReviews } from "@/lib/reviews";
import { useSession } from "@/lib/session";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";

const HEX = /^#[0-9a-f]{6}$/i;
type Draft = Pick<
  ReviewsSettings,
  "star_color" | "brand_color" | "widget_font" | "star_icon" | "name_format" | "date_format"
>;
const pick = (s: ReviewsSettings): Draft => ({
  star_color: s.star_color,
  brand_color: s.brand_color,
  widget_font: s.widget_font,
  star_icon: s.star_icon,
  name_format: s.name_format,
  date_format: s.date_format,
});

const ICONS: { value: ReviewStarIcon; label: string; Icon: LucideIcon }[] = [
  { value: "star", label: "Star", Icon: Star },
  { value: "heart", label: "Heart", Icon: Heart },
  { value: "paw", label: "Paw", Icon: PawPrint },
  { value: "circle", label: "Dot", Icon: Circle },
];
const NAMES: { value: ReviewNameFormat; label: string }[] = [
  { value: "full", label: "Full name" },
  { value: "first_initial", label: "First name and last initial" },
  { value: "initials", label: "Initials only" },
];
const SAMPLE_NAME = "Maya Lopez";

/**
 * Apps → Reviews → Settings → Look. Everything starts as "Use theme": review widgets follow
 * the live theme and change with it. A colour set here overrides it. Names, dates and the
 * rating icon apply to every widget on the storefront.
 */
export function ReviewsBrandingForm({ app }: { app: StoreAppDetail }) {
  const toast = useToast();
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.APPS_MANAGE);
  const action = useAppAction();
  const refresh = useRefreshReviews();
  const [saved, setSaved] = useState(app.settings as ReviewsSettings);
  const [d, setD] = useState<Draft>(() => pick(saved));
  const dirty = JSON.stringify(d) !== JSON.stringify(pick(saved));
  useUnsavedChangesGuard(dirty);

  const invalid = (["star_color", "brand_color"] as const).filter(
    (k) => d[k] !== null && !HEX.test(d[k]!),
  );

  const submit = () => {
    if (invalid.length) {
      toast.error("Enter colours as a hex code, like #f5a623.");
      return;
    }
    const body: Partial<ReviewsSettings> = { ...d };
    // Saving here ticks "Choose your star and brand colours" on the Dashboard.
    if (!saved.setup_done.includes("branding")) body.setup_done = [...saved.setup_done, "branding"];
    action.mutate(
      { kind: "settings", key: app.key, body },
      {
        onSuccess: (a) => {
          setSaved(a.settings as ReviewsSettings);
          setD(pick(a.settings as ReviewsSettings));
          refresh();
          toast.success("Look saved");
        },
        onError: (e) =>
          toast.error(e instanceof ApiError && e.fields.length ? "Check the colours." : e.message),
      },
    );
  };

  return (
    <div className="grid items-start gap-6 pb-20 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <fieldset disabled={!canEdit} className="flex flex-col gap-6">
          <legend className="sr-only">Look</legend>
          <Card>
            <CardHeader
              title="Colours"
              description="Review widgets use your theme's colours unless you choose your own here."
            />
            <CardBody className="flex flex-col gap-6">
              <ColourChoice
                label="Star colour"
                help="Stars in every review widget and on product cards."
                themeText="Your theme's accent colour"
                value={d.star_color}
                fallback="#f5a623"
                swatches={["#f5a623", "#e11d48", "#16a34a", "#2563eb", "#7c3aed", "#111214"]}
                onChange={(v) => setD((x) => ({ ...x, star_color: v }))}
                preview={(c) => (
                  <span className="inline-flex gap-0.5" style={{ color: c }} aria-hidden>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} className="size-5" fill="currentColor" />
                    ))}
                  </span>
                )}
              />
              <ColourChoice
                label="Email button colour"
                help="The button in review request, reminder and thank-you emails."
                themeText="Your theme's button colour"
                value={d.brand_color}
                fallback="#111214"
                swatches={["#111214", "#c2410c", "#16a34a", "#2563eb", "#7c3aed", "#be185d"]}
                onChange={(v) => setD((x) => ({ ...x, brand_color: v }))}
                preview={(c) => (
                  <span
                    aria-hidden
                    className="rounded-md px-3 py-1.5 text-sm font-medium"
                    style={{ background: c, color: textOn(c) }}
                  >
                    Write a review
                  </span>
                )}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Reviews on your store"
              description="How ratings, names and dates show in every review widget."
            />
            <CardBody className="flex flex-col gap-6">
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium text-fg">Rating icon</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {ICONS.map(({ value, label, Icon }) => (
                    <label
                      key={value}
                      className="flex cursor-pointer flex-col gap-2 rounded-lg border border-border p-3 text-sm transition-colors hover:bg-surface-hover has-[:checked]:border-fg has-[:checked]:ring-1 has-[:checked]:ring-fg"
                    >
                      <span
                        aria-hidden
                        className="flex gap-0.5"
                        style={{ color: starColour(d.star_color) }}
                      >
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Icon key={n} className="size-4" fill="currentColor" strokeWidth={0} />
                        ))}
                      </span>
                      <span className="flex items-center gap-2 font-medium">
                        <input
                          type="radio"
                          name="star_icon"
                          className="size-4 accent-[var(--cf-color-primary)]"
                          checked={d.star_icon === value}
                          onChange={() => setD((x) => ({ ...x, star_icon: value }))}
                        />
                        {label}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Reviewer names"
                  hint={`Shows as “${reviewerName(SAMPLE_NAME, d.name_format)}”.`}
                >
                  {({ id, describedBy }) => (
                    <Select
                      id={id}
                      aria-describedby={describedBy}
                      value={d.name_format}
                      onChange={(e) =>
                        setD((x) => ({ ...x, name_format: e.target.value as ReviewNameFormat }))
                      }
                    >
                      {NAMES.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Dates">
                  {({ id }) => (
                    <Select
                      id={id}
                      value={d.date_format}
                      onChange={(e) =>
                        setD((x) => ({ ...x, date_format: e.target.value as ReviewDateFormat }))
                      }
                    >
                      <option value="date">The date, like 12 Mar 2026</option>
                      <option value="relative">How long ago, like 3 days ago</option>
                    </Select>
                  )}
                </Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Font"
              description="Review widgets use one of your theme's fonts, so nothing extra loads."
            />
            <CardBody>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium text-fg">Widget font</legend>
                {(
                  [
                    ["body", "Theme body font", "The font of your product descriptions."],
                    ["heading", "Theme heading font", "The font of your page titles."],
                  ] as const
                ).map(([v, label, hint]) => (
                  <label key={v} className="flex items-start gap-3">
                    <input
                      type="radio"
                      name="widget_font"
                      className="mt-0.5 size-4 accent-[var(--cf-color-primary)]"
                      checked={d.widget_font === v}
                      onChange={() => setD((x) => ({ ...x, widget_font: v }))}
                    />
                    <span>
                      <span className="block text-sm font-medium">{label}</span>
                      <span className="block text-xs text-fg-muted">{hint}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            </CardBody>
          </Card>
        </fieldset>

        {canEdit && (
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              disabled={!dirty || action.isPending}
              onClick={() => setD(pick(saved))}
            >
              Discard
            </Button>
            <Button onClick={submit} loading={action.isPending} disabled={!dirty}>
              Save
            </Button>
          </div>
        )}
      </div>
      <LivePreview draft={d} />
    </div>
  );
}

/** "Use theme" or a colour of your own, with a picker, a hex field and a preview. */
function ColourChoice({
  label,
  help,
  themeText,
  value,
  fallback,
  onChange,
  preview,
  swatches,
}: {
  label: string;
  help: string;
  themeText: string;
  value: string | null;
  fallback: string;
  onChange: (v: string | null) => void;
  preview: (colour: string) => React.ReactNode;
  swatches: string[];
}) {
  const name = useId();
  const hexId = useId();
  const errId = useId();
  const custom = value !== null;
  const bad = custom && !HEX.test(value);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium text-fg">{label}</legend>
      <p className="text-xs text-fg-muted">{help}</p>
      <label className="flex items-center gap-3">
        <input
          type="radio"
          name={name}
          className="size-4 accent-[var(--cf-color-primary)]"
          checked={!custom}
          onChange={() => onChange(null)}
        />
        <span className="text-sm">
          Use theme <span className="text-fg-muted">({themeText})</span>
        </span>
      </label>
      <label className="flex items-center gap-3">
        <input
          type="radio"
          name={name}
          className="size-4 accent-[var(--cf-color-primary)]"
          checked={custom}
          onChange={() => onChange(fallback)}
        />
        <span className="text-sm">Choose a colour</span>
      </label>
      {custom && (
        <div className="ml-7 flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {swatches.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`${label}: ${c}`}
                aria-pressed={value.toLowerCase() === c}
                onClick={() => onChange(c)}
                className="size-8 rounded-full border border-border shadow-sm ring-offset-2 ring-offset-surface transition hover:scale-105 aria-pressed:ring-2 aria-pressed:ring-fg"
                style={{ background: c }}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="color"
              aria-label={`${label}: colour picker`}
              value={bad ? fallback : value}
              onChange={(e) => onChange(e.target.value)}
              className="h-9 w-12 cursor-pointer rounded-md border border-border bg-surface p-1"
            />
            <label htmlFor={hexId} className="sr-only">
              {`${label}: hex code`}
            </label>
            <Input
              id={hexId}
              value={value}
              invalid={bad}
              aria-describedby={bad ? errId : undefined}
              onChange={(e) => onChange(e.target.value.trim())}
              className="w-28 font-mono"
              maxLength={7}
            />
            {!bad && preview(value)}
            {bad && (
              <p id={errId} className="w-full text-sm text-danger">
                Enter a hex code, like {fallback}
              </p>
            )}
          </div>
        </div>
      )}
    </fieldset>
  );
}

/** A valid custom colour, or the sample colour that stands in for the theme's. */
const starColour = (c: string | null) => (c && HEX.test(c) ? c : "#f5a623");
const buttonColour = (c: string | null) => (c && HEX.test(c) ? c : "#111214");

const BARS: [number, number][] = [
  [5, 82],
  [4, 12],
  [3, 4],
  [2, 1],
  [1, 1],
];
const dayFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/**
 * The right-hand column: a sample reviews block and request email drawn with the draft, so
 * every change shows straight away. "Use theme" shows a sample colour: the storefront uses
 * the live theme's.
 */
function LivePreview({ draft }: { draft: Draft }) {
  const Icon = (ICONS.find((i) => i.value === draft.star_icon) ?? ICONS[0]!).Icon;
  const star = starColour(draft.star_color);
  const button = buttonColour(draft.brand_color);
  const icons = (size: string, n = 5) => (
    <span aria-hidden className="inline-flex gap-0.5" style={{ color: star }}>
      {Array.from({ length: n }, (_, i) => (
        <Icon key={i} className={size} fill="currentColor" strokeWidth={0} />
      ))}
    </span>
  );
  const posted = new Date(Date.now() - 3 * 86_400_000);
  const date = draft.date_format === "relative" ? "3 days ago" : dayFmt.format(posted);

  return (
    <aside
      aria-labelledby="look-preview"
      className="flex flex-col gap-3 lg:sticky lg:top-[calc(var(--cf-topbar-height)+1.5rem)]"
    >
      <div className="flex items-baseline justify-between">
        <h2 id="look-preview" className="text-sm font-semibold text-fg">
          Preview
        </h2>
        <span className="text-xs text-fg-muted">Updates as you change settings</span>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-card">
        <div className="border-b border-border bg-surface-sunken px-4 py-2 text-xs text-fg-muted">
          Product page · Reviews
        </div>
        <div className="flex flex-col gap-4 p-4">
          <p className="text-sm font-semibold text-fg">Customer reviews</p>
          <div className="flex items-center gap-4">
            <div className="flex flex-col items-start gap-1">
              <span className="text-3xl font-bold leading-none text-fg">4.8</span>
              {icons("size-4")}
              <span className="text-xs text-fg-muted">126 reviews</span>
            </div>
            <ul aria-hidden className="flex flex-1 flex-col gap-1">
              {BARS.map(([n, pct]) => (
                <li key={n} className="flex items-center gap-2 text-[11px] text-fg-muted">
                  <span className="w-2 text-right">{n}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${pct}%`, background: star }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <article className="flex flex-col gap-1.5 border-t border-border pt-4">
            <div className="flex items-center justify-between gap-2">
              {icons("size-3.5")}
              <span className="text-xs text-fg-muted">{date}</span>
            </div>
            <p className="flex items-center gap-2 text-sm font-medium text-fg">
              {reviewerName(SAMPLE_NAME, draft.name_format)}
              <span className="rounded-full bg-success-subtle px-2 py-0.5 text-[10px] font-medium text-success">
                Verified buyer
              </span>
            </p>
            <p className="text-sm text-fg-muted">
              Soft, breathable and fits true to size. Already ordered a second colour.
            </p>
          </article>
          <p className="text-[11px] text-fg-subtle">
            Text uses your theme&apos;s {draft.widget_font === "heading" ? "heading" : "body"} font.
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-card">
        <div className="border-b border-border bg-surface-sunken px-4 py-2 text-xs text-fg-muted">
          Review request email
        </div>
        <div className="flex flex-col items-center gap-2 p-5 text-center">
          <p className="text-sm font-semibold text-fg">How was your order?</p>
          {icons("size-5")}
          <span
            className="mt-1 rounded-md px-4 py-2 text-sm font-medium"
            style={{ background: button, color: textOn(button) }}
          >
            Write a review
          </span>
        </div>
      </div>

      {(draft.star_color === null || draft.brand_color === null) && (
        <p className="text-xs text-fg-muted">
          Colours set to “Use theme” show a sample here. Your store uses your theme&apos;s colours.
        </p>
      )}
    </aside>
  );
}
