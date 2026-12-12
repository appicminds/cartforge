"use client";

import { useId, useState } from "react";
import { Star } from "lucide-react";
import { PERMISSIONS, type StoreAppDetail } from "@cartforge/types";
import { textOn } from "@cartforge/theme-engine";
import type { ReviewsSettings } from "@cartforge/validation";
import { Button, Card, CardBody, CardHeader, Input, useToast } from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { useAppAction } from "@/lib/apps";
import { useRefreshReviews } from "@/lib/reviews";
import { useSession } from "@/lib/session";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";

const HEX = /^#[0-9a-f]{6}$/i;
type Draft = Pick<ReviewsSettings, "star_color" | "brand_color" | "widget_font">;
const pick = (s: ReviewsSettings): Draft => ({
  star_color: s.star_color,
  brand_color: s.brand_color,
  widget_font: s.widget_font,
});

/**
 * Apps → Reviews → Settings → Branding. Everything starts as "Use theme": review
 * widgets follow the live theme and change with it. A colour set here overrides it.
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
          toast.success("Branding saved");
        },
        onError: (e) =>
          toast.error(e instanceof ApiError && e.fields.length ? "Check the colours." : e.message),
      },
    );
  };

  return (
    <div className="flex flex-col gap-6 pb-20">
      <fieldset disabled={!canEdit} className="flex flex-col gap-6">
        <legend className="sr-only">Branding</legend>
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
}: {
  label: string;
  help: string;
  themeText: string;
  value: string | null;
  fallback: string;
  onChange: (v: string | null) => void;
  preview: (colour: string) => React.ReactNode;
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
        <div className="ml-7 flex flex-wrap items-center gap-3">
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
      )}
    </fieldset>
  );
}
