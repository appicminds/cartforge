"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import {
  PERMISSIONS,
  WISHLIST_EMAIL_PLACEHOLDER_LABELS,
  WISHLIST_EMAILS,
  wishlistEmailDef,
  type StoreAppDetail,
  type WishlistEmailKind,
  type WishlistEmailWords,
} from "@cartforge/types";
import type { WishlistEmailOverride, WishlistSettings } from "@cartforge/validation";
import { Button, Card, CardBody, cn, ConfirmDialog, Field, Input, useToast } from "@cartforge/ui";
import {
  EMAIL_WORD_KEYS,
  EmailPreview,
  emailWordErrors,
  EmailWordsFields,
} from "@/components/apps/email-editor-parts";
import { useAppAction } from "@/lib/apps";
import { useSession } from "@/lib/session";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";
import { useRefreshWishlist, useWishlistEmailPreview, useWishlistEmailTest } from "@/lib/wishlist";

type Toggles = Pick<
  WishlistSettings,
  "back_in_stock_email" | "price_drop_email" | "low_stock_email" | "reminder_email"
>;
type Draft = {
  on: Toggles;
  batch_per_unit: number;
  words: Record<WishlistEmailKind, WishlistEmailWords>;
};

const fromSettings = (s: WishlistSettings): Draft => ({
  on: {
    back_in_stock_email: s.back_in_stock_email,
    price_drop_email: s.price_drop_email,
    low_stock_email: s.low_stock_email,
    reminder_email: s.reminder_email,
  },
  batch_per_unit: s.batch_per_unit,
  words: Object.fromEntries(
    WISHLIST_EMAILS.map((e) => [e.key, { ...e.defaults, ...s.emails?.[e.key] }]),
  ) as Draft["words"],
});

/** Only what differs from the default is saved, so later default wording still applies. */
function toOverride(kind: WishlistEmailKind, words: WishlistEmailWords): WishlistEmailOverride {
  const def = wishlistEmailDef(kind).defaults;
  const o: WishlistEmailOverride = {};
  for (const k of EMAIL_WORD_KEYS) {
    const v = words[k].trim();
    if (v && v !== def[k]) o[k] = v;
  }
  return o;
}

/** When each email goes out, with this store's numbers. */
function when(kind: WishlistEmailKind, s: WishlistSettings): string {
  return {
    back_in_stock: "When a size they asked about is back",
    price_drop: `When a saved item is ${s.price_drop_percent}% or more cheaper`,
    low_stock: `When a saved item is down to ${s.low_stock_at} left`,
    reminder: `${s.reminder_days} days after saving, if not bought`,
  }[kind];
}

const ABOUT: Record<WishlistEmailKind, string> = {
  back_in_stock:
    "Sent once to each waiting shopper. When stock is low, it goes out in batches so nobody is emailed about an item that already sold out again.",
  price_drop:
    "Sent once per saved item, to shoppers who said yes to your emails. Counts towards your plan's monthly email allowance.",
  low_stock:
    "Sent once per saved item, to shoppers who said yes to your emails. Counts towards your plan's monthly email allowance.",
  reminder:
    "Skips what the shopper has bought since. Counts towards your plan's monthly email allowance.",
};

/** Apps → Wishlist → Emails: the four emails, their words and a live preview. */
export function WishlistEmails({ app }: { app: StoreAppDetail }) {
  const settings = app.settings as WishlistSettings;
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.APPS_MANAGE);
  const toast = useToast();
  const action = useAppAction();
  const refresh = useRefreshWishlist();
  const test = useWishlistEmailTest();
  const saved = fromSettings(settings);
  const [d, setD] = useState<Draft>(saved);
  const [kind, setKind] = useState<WishlistEmailKind>("back_in_stock");
  const [resetting, setResetting] = useState(false);
  const dirty = JSON.stringify(d) !== JSON.stringify(saved);
  useUnsavedChangesGuard(dirty);
  const def = wishlistEmailDef(kind);

  // The preview follows the draft after a short pause in typing.
  const draft = { kind, ...toOverride(kind, d.words[kind]) };
  const [shown, setShown] = useState(draft);
  const key = JSON.stringify(draft);
  useEffect(() => {
    const t = setTimeout(() => setShown(JSON.parse(key)), 350);
    return () => clearTimeout(t);
  }, [key]);
  const preview = useWishlistEmailPreview(shown);

  const invalid = WISHLIST_EMAILS.some(
    (e) => Object.keys(emailWordErrors(d.words[e.key])).length > 0,
  );
  const edited = Object.keys(toOverride(kind, d.words[kind])).length > 0;

  const save = (next: Draft, done: string, after?: () => void) => {
    const emails = Object.fromEntries(
      WISHLIST_EMAILS.map((e) => [e.key, toOverride(e.key, next.words[e.key])]).filter(
        ([, o]) => Object.keys(o as object).length,
      ),
    );
    const chose = JSON.stringify(next.on) !== JSON.stringify(saved.on);
    action.mutate(
      {
        kind: "settings",
        key: "wishlist",
        body: {
          ...next.on,
          batch_per_unit: next.batch_per_unit,
          emails,
          // Choosing the emails ticks its Getting started step.
          ...(chose &&
            Object.values(next.on).some(Boolean) && {
              setup_done: [...new Set([...settings.setup_done, "emails"])],
            }),
        },
      },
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
          <h2 className="text-lg font-semibold text-fg">Emails</h2>
          <p className="text-sm text-fg-muted">
            They use your store&apos;s logo, colours and fonts. A shopper gets at most one of these
            emails a day.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={Object.keys(emailWordErrors(d.words[kind])).length > 0 || test.isPending}
            onClick={() =>
              test.mutate(draft, {
                onSuccess: (r) => {
                  refresh();
                  toast.success(`Test email sent to ${r.to}`);
                },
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
                onClick={() => save(d, "Emails saved")}
              >
                Save
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_minmax(0,1fr)]">
        <fieldset disabled={!canEdit} className="min-w-0">
          <legend className="sr-only">Which emails go out</legend>
          <Card>
            <CardBody className="p-2">
              <ul aria-label="Emails" className="flex flex-col gap-1">
                {WISHLIST_EMAILS.map((e) => (
                  <li
                    key={e.key}
                    className={cn(
                      "flex items-start gap-3 rounded-lg border-l-2 px-3 py-2.5",
                      e.key === kind
                        ? "border-primary bg-primary-subtle"
                        : "border-transparent hover:bg-surface-sunken",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setKind(e.key)}
                      aria-current={e.key === kind ? "true" : undefined}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block text-sm font-medium text-fg">{e.name}</span>
                      <span className="block text-xs text-fg-muted">{when(e.key, settings)}</span>
                    </button>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={d.on[e.toggle]}
                      onChange={(ev) =>
                        setD((x) => ({ ...x, on: { ...x.on, [e.toggle]: ev.target.checked } }))
                      }
                      className="mt-1 size-4 accent-[var(--cf-color-primary)]"
                      aria-label={`${e.name} email on`}
                    />
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        </fieldset>

        <fieldset disabled={!canEdit} className="min-w-0">
          <legend className="sr-only">Words of the {def.name} email</legend>
          <Card>
            <CardBody className="flex flex-col gap-4">
              <div>
                <h3 className="font-semibold text-fg">{def.name}</h3>
                <p className="text-sm text-fg-muted">{ABOUT[kind]}</p>
              </div>
              <EmailWordsFields
                key={kind}
                words={d.words[kind]}
                bodyRows={4}
                onChange={(words) => setD((x) => ({ ...x, words: { ...x.words, [kind]: words } }))}
                placeholders={def.placeholders.map((p) => ({
                  key: p,
                  label: WISHLIST_EMAIL_PLACEHOLDER_LABELS[p] ?? p,
                }))}
              />
              {kind !== "back_in_stock" && (
                <p className="text-xs text-fg-muted">
                  One email can carry up to 4 saved items. With several, the default words change to
                  fit, and {"{product}"} reads &quot;Dress and 2 more&quot;.
                </p>
              )}
              {kind === "back_in_stock" && (
                <Field
                  label="When stock is low, send in batches of"
                  hint="Shoppers per unit in stock, first asked first. The next batch goes a day later."
                >
                  {({ id, describedBy }) => (
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      type="number"
                      min={1}
                      max={1000}
                      value={d.batch_per_unit}
                      onChange={(e) =>
                        setD((x) => ({
                          ...x,
                          batch_per_unit: Math.max(
                            1,
                            Math.min(1000, Math.round(Number(e.target.value)) || 1),
                          ),
                        }))
                      }
                      className="w-28"
                    />
                  )}
                </Field>
              )}
              {kind !== "back_in_stock" && (
                <p className="text-xs text-fg-muted">
                  Change when it goes out in{" "}
                  <Link href="/admin/apps/wishlist/settings" className="underline">
                    Settings → Email rules
                  </Link>
                  .
                </p>
              )}
              {edited && canEdit && (
                <Button variant="link" className="self-start" onClick={() => setResetting(true)}>
                  Reset to the default words
                </Button>
              )}
            </CardBody>
          </Card>
        </fieldset>

        <EmailPreview
          label="Preview, in your store's look"
          name={def.name}
          subject={preview.data?.subject}
          html={preview.data?.html}
          error={preview.isError ? preview.error.message : undefined}
          note="Sample: the preview uses a made-up shopper and your newest product. Shoppers see their own."
        />
      </div>

      <ConfirmDialog
        open={resetting}
        title="Reset to the default words?"
        description={`Your changes to the ${def.name} email's words are removed.`}
        confirmLabel="Reset"
        pending={action.isPending}
        onClose={() => setResetting(false)}
        onConfirm={() => {
          const next = { ...d, words: { ...d.words, [kind]: { ...def.defaults } } };
          save(next, "Email reset", () => {
            setD(next);
            setResetting(false);
          });
        }}
      />
    </div>
  );
}
