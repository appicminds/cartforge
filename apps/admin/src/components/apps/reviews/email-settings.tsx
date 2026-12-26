"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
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
  ConfirmDialog,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import {
  EMAIL_WORD_KEYS,
  EmailPreview,
  emailWordErrors,
  EmailWordsFields,
} from "@/components/apps/email-editor-parts";
import { useAppAction } from "@/lib/apps";
import {
  useRefreshReviews,
  useReviewEmailPreview,
  useReviewEmails,
  useReviewEmailTest,
} from "@/lib/reviews";
import { useSession } from "@/lib/session";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";

type Draft = { words: ReviewEmailWords; blocks: Record<string, boolean> };

/** Only what differs from the default is saved, so later default wording still applies. */
function toOverride(key: ReviewEmailKey, d: Draft): ReviewEmailOverride {
  const def = reviewEmailDef(key).defaults;
  const o: ReviewEmailOverride = {};
  for (const k of EMAIL_WORD_KEYS) {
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
  const dirty = JSON.stringify(d) !== JSON.stringify(saved);
  useUnsavedChangesGuard(dirty);

  // The preview follows the draft after a short pause in typing.
  const [shown, setShown] = useState(d);
  useEffect(() => {
    const t = setTimeout(() => setShown(d), 350);
    return () => clearTimeout(t);
  }, [d]);
  const preview = useReviewEmailPreview(view.key, toOverride(view.key, shown));

  const invalid = Object.keys(emailWordErrors(d.words)).length > 0;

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
            <Mail aria-hidden className="size-4" />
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
              <EmailWordsFields
                words={d.words}
                onChange={(words) => setD((x) => ({ ...x, words }))}
                placeholders={def.placeholders.map((p) => ({
                  key: p,
                  label: REVIEW_EMAIL_PLACEHOLDER_LABELS[p] ?? p,
                }))}
              />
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

        <EmailPreview
          name={def.name}
          subject={preview.data?.subject}
          html={preview.data?.html}
          error={preview.isError ? preview.error.message : undefined}
          note="The preview uses a sample customer and order. Customers see their own."
        />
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
