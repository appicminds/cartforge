"use client";

import Link from "next/link";
import { useState } from "react";
import { PERMISSIONS, type StoreAppDetail } from "@cartforge/types";
import type { ReviewsSettings } from "@cartforge/validation";
import { Button, Card, CardBody, CardHeader, Field, Textarea, useToast } from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { useAppAction } from "@/lib/apps";
import { useSession } from "@/lib/session";
import { useStoreSettings } from "@/lib/store";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Apps → Reviews → Settings → Notifications: emails to the store about its reviews.
 * Each switch saves as it changes; the addresses have their own Save.
 */
export function ReviewsNotificationsForm({ app }: { app: StoreAppDetail }) {
  const toast = useToast();
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.APPS_MANAGE);
  const action = useAppAction();
  const contact = useStoreSettings().data?.contact_email ?? null;
  const [s, setS] = useState(app.settings as ReviewsSettings);
  const [list, setList] = useState(s.notify_emails.join("\n"));
  const save = (body: Partial<ReviewsSettings>, done: string) =>
    action.mutate(
      { kind: "settings", key: app.key, body },
      {
        onSuccess: (a) => {
          const next = a.settings as ReviewsSettings;
          setS(next);
          setList(next.notify_emails.join("\n"));
          toast.success(done);
        },
        onError: (e) => toast.error(e.message),
      },
    );

  const addresses = list
    .split(/[\s,;]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  const bad = addresses.find((a) => !EMAIL.test(a));
  const error = bad
    ? `${bad} isn't an email address`
    : addresses.length > 5
      ? "Up to 5 addresses"
      : undefined;
  const dirty = addresses.join("\n") !== s.notify_emails.join("\n");

  return (
    <fieldset disabled={!canEdit || action.isPending} className="flex flex-col gap-6">
      <legend className="sr-only">Notifications</legend>
      <Card>
        <CardHeader title="Emails to you" />
        <CardBody className="flex flex-col gap-4">
          <Toggle
            label="New reviews"
            description="An email for each review a customer writes, with Publish and Reply buttons."
            checked={s.new_review_digest}
            onChange={(v) =>
              save({ new_review_digest: v }, v ? "New review emails on" : "New review emails off")
            }
          />
          <Toggle
            label="New questions"
            description="An email for each question a shopper asks, with an Answer button."
            checked={s.new_question_alert}
            onChange={(v) =>
              save(
                { new_question_alert: v },
                v ? "New question emails on" : "New question emails off",
              )
            }
          />
          <Toggle
            label="Weekly summary"
            description="Every Monday: requests sent, clicks, new reviews and what's waiting for you."
            checked={s.weekly_summary}
            onChange={(v) =>
              save({ weekly_summary: v }, v ? "Weekly summary on" : "Weekly summary off")
            }
          />
          <p className="text-sm text-fg-muted">
            Change their words in{" "}
            <Link href="/admin/apps/reviews/settings/emails" className="text-primary underline">
              Emails
            </Link>
            .
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Who gets them"
          description={
            contact
              ? `Leave empty to use your store's contact email, ${contact}.`
              : "Leave empty to use your store's contact email (Settings → General)."
          }
        />
        <CardBody className="flex flex-col gap-3 pt-0">
          <Field label="Email addresses" hint="One per line, up to 5." error={error}>
            {({ id, describedBy }) => (
              <Textarea
                id={id}
                aria-describedby={describedBy}
                rows={3}
                value={list}
                invalid={Boolean(error)}
                onChange={(e) => setList(e.target.value)}
              />
            )}
          </Field>
          {canEdit && (
            <div className="flex gap-2">
              <Button
                disabled={!dirty || Boolean(error)}
                onClick={() => save({ notify_emails: addresses }, "Addresses saved")}
              >
                Save
              </Button>
              <Button
                variant="secondary"
                disabled={!dirty}
                onClick={() => setList(s.notify_emails.join("\n"))}
              >
                Discard
              </Button>
            </div>
          )}
        </CardBody>
      </Card>
    </fieldset>
  );
}
