"use client";

import { useState } from "react";
import { PERMISSIONS, type StoreAppDetail } from "@cartforge/types";
import type { ReviewsSettings } from "@cartforge/validation";
import { Card, CardBody, CardHeader, useToast } from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { useAppAction } from "@/lib/apps";
import { useSession } from "@/lib/session";

/**
 * Apps → Reviews → Settings → Notifications: emails to the store about its reviews.
 * Each switch saves as it changes. (The weekly summary comes with the emails step.)
 */
export function ReviewsNotificationsForm({ app }: { app: StoreAppDetail }) {
  const toast = useToast();
  const { can } = useSession();
  const action = useAppAction();
  const [s, setS] = useState(app.settings as ReviewsSettings);
  const save = (body: Partial<ReviewsSettings>, done: string) =>
    action.mutate(
      { kind: "settings", key: app.key, body },
      {
        onSuccess: (a) => {
          setS(a.settings as ReviewsSettings);
          toast.success(done);
        },
        onError: (e) => toast.error(e.message),
      },
    );
  return (
    <fieldset disabled={!can(PERMISSIONS.APPS_MANAGE) || action.isPending}>
      <legend className="sr-only">Notifications</legend>
      <Card>
        <CardHeader
          title="Emails to you"
          description="Sent to your store's contact email (Settings → General)."
        />
        <CardBody>
          <Toggle
            label="New reviews"
            description="One email on days with new reviews, with the ones waiting for approval."
            checked={s.new_review_digest}
            onChange={(v) =>
              save({ new_review_digest: v }, v ? "New review emails on" : "New review emails off")
            }
          />
        </CardBody>
      </Card>
    </fieldset>
  );
}
