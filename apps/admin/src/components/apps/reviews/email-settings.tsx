"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Monitor, Smartphone } from "lucide-react";
import {
  PERMISSIONS,
  REVIEW_EMAIL_PLACEHOLDER_LABELS,
  REVIEW_EMAILS,
  reviewEmailDef,
  type ReviewEmailKey,
  type ReviewEmailView,
  type ReviewEmailWords,
  type StoreAppDetail,
} from "@cartforge/types";
import type { ReviewEmailOverride, ReviewsSettings } from "@cartforge/validation";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  cn,
  ConfirmDialog,
  Field,
  Input,
  Skeleton,
  Textarea,
  useToast,
} from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { useAppAction } from "@/lib/apps";
import {
  useRefreshReviews,
  useReviewEmailPreview,
  useReviewEmails,
  useReviewEmailTest,
} from "@/lib/reviews";
import { useSession } from "@/lib/session";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";

const LIMITS: Record<keyof ReviewEmailWords, number> = {
  subject: 150,
  heading: 120,
  body: 2000,
  button: 40,
};

type Draft = { words: ReviewEmailWords; blocks: Record<string, boolean> };

/** Only what differs from the default is saved, so later default wording still applies. */
function toOverride(key: ReviewEmailKey, d: Draft): ReviewEmailOverride {
  const def = reviewEmailDef(key).defaults;
  const o: ReviewEmailOverride = {};
  for (const k of Object.keys(LIMITS) as (keyof ReviewEmailWords)[]) {
    const v = d.words[k].trim();
    if (v && v !== def[k]) o[k] = v;
  }
  const off = Object.fromEntries(Object.entries(d.blocks).filter(([, on]) => !on));
  if (Object.keys(off).length) o.blocks = off;
  return o;
}

/** Apps → Reviews → Settings → Emails: the list, and one email's editor (?email=key). */
export function ReviewsEmailSettings({ app }: { app: StoreAppDetail }) {
  const q = useReviewEmails();
  const params = useSearchParams();
  const editing = REVIEW_EMAILS.find((e) => e.key === params.get("email"))?.key;
  if (q.isError)
    return (
      <Alert tone="danger" title="Couldn't load the emails">
        {q.error.message}
      </Alert>
    );
  if (!q.data) return <Skeleton className="h-96 w-full" />;
  const view = editing && q.data.find((v) => v.key === editing);
  return view ? <EmailEditor key={view.key} app={app} view={view} /> : <EmailList views={q.data} />;
}

function EmailList({ views }: { views: ReviewEmailView[] }) {
  const path = usePathname();
  const group = (audience: "buyer" | "merchant", title: string, description: string) => (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody className="pt-0">
        <ul className="divide-y divide-border" aria-label={title}>
          {REVIEW_EMAILS.filter((e) => e.audience === audience).map((e) => {
            const v = views.find((x) => x.key === e.key)!;
            return (
              <li key={e.key} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-medium text-fg">
                    {e.name}
                    {v.edited && <Badge tone="info">Edited</Badge>}
                  </p>
                  <p className="text-sm text-fg-muted">{e.when}</p>
                </div>
                <Button variant="secondary" size="sm" asChild>
                  <Link href={`${path}?email=${e.key}`} aria-label={`Edit ${e.name}`}>
                    Edit
                  </Link>
                </Button>
              </li>
            );
          })}
        </ul>
      </CardBody>
    </Card>
  );
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-fg-muted">
        Every email uses your theme's logo and colours (Settings → Look). Change the words, or turn
        parts off.
      </p>
      {group(
        "buyer",
        "To customers",
        "Sent from your store's name; replies go to your contact email.",
      )}
      {group("merchant", "To you", "Turn these on or off in Notifications.")}
    </div>
  );
}

function EmailEditor({ app, view }: { app: StoreAppDetail; view: ReviewEmailView }) {
  const def = reviewEmailDef(view.key);
  const path = usePathname();
  const toast = useToast();
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.APPS_MANAGE);
  const action = useAppAction();
  const refresh = useRefreshReviews();
  const test = useReviewEmailTest(view.key);
  const saved: Draft = { words: view.words, blocks: view.blocks };
  const [d, setD] = useState<Draft>(saved);
  const [resetting, setResetting] = useState(false);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const dirty = JSON.stringify(d) !== JSON.stringify(saved);
  useUnsavedChangesGuard(dirty);

  // The preview follows the draft after a short pause in typing.
  const [shown, setShown] = useState(d);
  useEffect(() => {
    const t = setTimeout(() => setShown(d), 350);
    return () => clearTimeout(t);
  }, [d]);
  const preview = useReviewEmailPreview(view.key, toOverride(view.key, shown));

  const errors: Partial<Record<keyof ReviewEmailWords, string>> = {};
  for (const k of Object.keys(LIMITS) as (keyof ReviewEmailWords)[]) {
    if (!d.words[k].trim()) errors[k] = "Can't be empty";
    else if (d.words[k].length > LIMITS[k]) errors[k] = `Up to ${LIMITS[k]} characters`;
  }
  const invalid = Object.keys(errors).length > 0;

  // Placeholders go into the field last typed in.
  const refs = useRef<
    Partial<Record<keyof ReviewEmailWords, HTMLInputElement | HTMLTextAreaElement>>
  >({});
  const last = useRef<keyof ReviewEmailWords>("body");
  const insert = (name: string) => {
    const k = last.current;
    const el = refs.current[k];
    const v = d.words[k];
    const at = el?.selectionStart ?? v.length;
    const end = el?.selectionEnd ?? at;
    const token = `{${name}}`;
    setD((x) => ({ ...x, words: { ...x.words, [k]: v.slice(0, at) + token + v.slice(end) } }));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  };

  const settings = app.settings as ReviewsSettings;
  const save = (override: ReviewEmailOverride | null, done: string, after?: () => void) => {
    const emails = { ...settings.emails };
    if (override && Object.keys(override).length) emails[view.key] = override;
    else delete emails[view.key];
    action.mutate(
      { kind: "settings", key: app.key, body: { emails } },
      {
        onSuccess: () => {
          refresh();
          after?.();
          toast.success(done);
        },
        onError: (e) => toast.error(e.message),
      },
    );
  };

  const field = (k: keyof ReviewEmailWords, label: string, long = false) => (
    <Field label={label} error={errors[k]}>
      {({ id, describedBy }) =>
        long ? (
          <Textarea
            id={id}
            ref={(el) => void (refs.current[k] = el ?? undefined)}
            aria-describedby={describedBy}
            rows={6}
            value={d.words[k]}
            invalid={Boolean(errors[k])}
            onFocus={() => (last.current = k)}
            onChange={(e) => setD((x) => ({ ...x, words: { ...x.words, [k]: e.target.value } }))}
          />
        ) : (
          <Input
            id={id}
            ref={(el) => void (refs.current[k] = el ?? undefined)}
            aria-describedby={describedBy}
            value={d.words[k]}
            invalid={Boolean(errors[k])}
            onFocus={() => (last.current = k)}
            onChange={(e) => setD((x) => ({ ...x, words: { ...x.words, [k]: e.target.value } }))}
          />
        )
      }
    </Field>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={path} className="text-sm text-fg-muted hover:text-fg">
            ← All emails
          </Link>
          <h2 className="mt-1 text-lg font-semibold text-fg">{def.name}</h2>
          <p className="text-sm text-fg-muted">{def.when}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={invalid || test.isPending}
            onClick={() =>
              test.mutate(toOverride(view.key, d), {
                onSuccess: (r) => toast.success(`Test email sent to ${r.to}`),
                onError: (e) => toast.error(e.message),
              })
            }
          >
            {test.isPending ? "Sending…" : "Send me a test"}
          </Button>
          {canEdit && (
            <>
              <Button variant="secondary" disabled={!dirty} onClick={() => setD(saved)}>
                Discard
              </Button>
              <Button
                disabled={!dirty || invalid || action.isPending}
                onClick={() => save(toOverride(view.key, d), "Email saved")}
              >
                Save
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <fieldset disabled={!canEdit} className="flex min-w-0 flex-col gap-4">
          <legend className="sr-only">Words and parts of the email</legend>
          <Card>
            <CardBody className="flex flex-col gap-4">
              {field("subject", "Subject")}
              {field("heading", "Heading")}
              {field("body", "Text", true)}
              {field("button", "Button")}
              <div>
                <p className="mb-1.5 text-sm font-medium text-fg">Insert</p>
                <div className="flex flex-wrap gap-1.5">
                  {def.placeholders.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => insert(p)}
                      title={`Adds {${p}}`}
                      className="rounded-full border border-border px-2.5 py-1 text-xs text-fg hover:bg-surface-sunken"
                    >
                      <span className="sr-only">Insert </span>
                      {REVIEW_EMAIL_PLACEHOLDER_LABELS[p] ?? p}
                    </button>
                  ))}
                </div>
              </div>
            </CardBody>
          </Card>
          {def.blocks.length > 0 && (
            <Card>
              <CardHeader title="Parts" />
              <CardBody className="flex flex-col gap-3 pt-0">
                {def.blocks.map((b) => (
                  <Toggle
                    key={b.key}
                    label={b.label}
                    checked={d.blocks[b.key] ?? true}
                    onChange={(on) => setD((x) => ({ ...x, blocks: { ...x.blocks, [b.key]: on } }))}
                  />
                ))}
              </CardBody>
            </Card>
          )}
          {view.edited && canEdit && (
            <Button variant="link" className="self-start" onClick={() => setResetting(true)}>
              Reset to the default words
            </Button>
          )}
        </fieldset>

        <section aria-label="Preview" className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 truncate text-sm text-fg">
              <span className="text-fg-muted">Subject: </span>
              <span data-testid="preview-subject">{preview.data?.subject ?? "…"}</span>
            </p>
            <div role="group" aria-label="Preview size" className="flex gap-1">
              {(
                [
                  ["desktop", Monitor, "Desktop"],
                  ["mobile", Smartphone, "Mobile"],
                ] as const
              ).map(([k, Icon, label]) => (
                <Button
                  key={k}
                  size="sm"
                  variant={device === k ? "secondary" : "ghost"}
                  aria-pressed={device === k}
                  onClick={() => setDevice(k)}
                >
                  <Icon aria-hidden className="size-4" />
                  {label}
                </Button>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-border bg-surface-sunken p-3">
            {preview.data ? (
              <iframe
                title={`Preview of the ${def.name} email`}
                sandbox=""
                srcDoc={preview.data.html}
                className={cn(
                  "mx-auto block h-[640px] rounded-lg border-0 bg-white transition-[width]",
                  device === "mobile" ? "w-[375px] max-w-full" : "w-full",
                )}
              />
            ) : preview.isError ? (
              <p className="p-6 text-sm text-danger">{preview.error.message}</p>
            ) : (
              <Skeleton className="h-[640px] w-full" />
            )}
          </div>
          <p className="text-xs text-fg-muted">
            The preview uses a sample customer and order. Customers see their own.
          </p>
        </section>
      </div>

      <ConfirmDialog
        open={resetting}
        title="Reset to the default words?"
        description="Your changes to this email's words and parts are removed."
        confirmLabel="Reset"
        pending={action.isPending}
        onClose={() => setResetting(false)}
        onConfirm={() =>
          save(null, "Email reset", () => {
            setD({
              words: { ...def.defaults },
              blocks: Object.fromEntries(def.blocks.map((b) => [b.key, true])),
            });
            setResetting(false);
          })
        }
      />
    </div>
  );
}
