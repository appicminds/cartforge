"use client";

import { cloneElement, useState, type ReactElement } from "react";
import { PERMISSIONS, type StoreAppDetail } from "@cartforge/types";
import type { PopupsSettings } from "@cartforge/validation";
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
import { Toggle } from "@/components/toggle";
import { useAppAction } from "@/lib/apps";
import { useRefreshPopups } from "@/lib/popups";
import { useSession } from "@/lib/session";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";

type Editable = Pick<
  PopupsSettings,
  | "welcome_email"
  | "double_opt_in"
  | "consent_text"
  | "hide_from_subscribed"
  | "default_wait_days"
  | "new_subscriber_digest"
>;
const KEYS: (keyof Editable)[] = [
  "welcome_email",
  "double_opt_in",
  "consent_text",
  "hide_from_subscribed",
  "default_wait_days",
  "new_subscriber_digest",
];
const pick = (s: PopupsSettings): Editable =>
  Object.fromEntries(KEYS.map((k) => [k, s[k]])) as Editable;

/** Apps → Popups → Settings: emails, consent and who never sees a form. */
export function PopupsSettingsForm({ app }: { app: StoreAppDetail }) {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.APPS_MANAGE);
  const initial = pick(app.settings as PopupsSettings);
  const [draft, setDraft] = useState(initial);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  useUnsavedChangesGuard(dirty);
  const action = useAppAction();
  const refresh = useRefreshPopups();
  const toast = useToast();
  const set = <K extends keyof Editable>(k: K, v: Editable[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  const save = () =>
    action.mutate(
      {
        kind: "settings",
        key: "popups",
        body: {
          ...draft,
          // Saving the welcome email ticks its Getting started step.
          ...(draft.welcome_email && {
            setup_done: [
              ...new Set([...(app.settings as PopupsSettings).setup_done, "welcome_email"]),
            ],
          }),
        },
      },
      {
        onSuccess: () => {
          refresh();
          toast.success("Settings saved");
        },
        onError: (e) => toast.error(e.message),
      },
    );

  return (
    <form
      className="flex max-w-2xl flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <fieldset disabled={!canEdit} className="flex flex-col gap-6">
        <Card>
          <CardHeader title="Emails" />
          <CardBody className="flex flex-col gap-4 pt-0">
            <Toggle
              label="Send a welcome email"
              description="Right after signup (or after they confirm), with their code and when it ends. In your store's email look."
              checked={draft.welcome_email}
              onChange={(v) => set("welcome_email", v)}
            />
            <F
              label="Ask shoppers to confirm their email"
              hint="They click a link before they're subscribed and get their code. Some countries expect it."
            >
              <Select
                value={draft.double_opt_in}
                onChange={(e) => set("double_opt_in", e.target.value as Editable["double_opt_in"])}
              >
                <option value="required_markets">
                  Only where it&apos;s expected (Germany, Austria, Switzerland, Luxembourg)
                </option>
                <option value="always">Always</option>
                <option value="never">Never</option>
              </Select>
            </F>
            <Toggle
              label="Email me a daily list of new subscribers"
              description="Sent to the store's staff email once a day, only on days with signups."
              checked={draft.new_subscriber_digest}
              onChange={(v) => set("new_subscriber_digest", v)}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Consent" />
          <CardBody className="flex flex-col gap-4 pt-0">
            <F
              label="Words under the button"
              hint="{store} becomes your store's name. We keep the exact words each subscriber agreed to."
            >
              <Textarea
                rows={3}
                maxLength={400}
                value={draft.consent_text}
                onChange={(e) => set("consent_text", e.target.value)}
              />
            </F>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Who sees forms" />
          <CardBody className="flex flex-col gap-4 pt-0">
            <Toggle
              label="Hide forms from customers who already get my emails"
              description="When they're signed in."
              checked={draft.hide_from_subscribed}
              onChange={(v) => set("hide_from_subscribed", v)}
            />
            <F
              label="After someone closes a form, wait (days)"
              hint="For new forms. Each form can change it."
            >
              <Input
                type="number"
                min={0}
                max={365}
                value={draft.default_wait_days}
                onChange={(e) =>
                  set("default_wait_days", Math.max(0, Math.min(365, Number(e.target.value) || 0)))
                }
                className="w-28"
              />
            </F>
          </CardBody>
        </Card>
      </fieldset>
      {canEdit && (
        <div className="flex gap-3">
          <Button type="submit" disabled={!dirty || action.isPending || !draft.consent_text.trim()}>
            {action.isPending ? "Saving…" : "Save"}
          </Button>
          {dirty && (
            <Button type="button" variant="ghost" onClick={() => setDraft(initial)}>
              Discard
            </Button>
          )}
        </div>
      )}
    </form>
  );
}

/** A labelled field: the label points at the control inside. */
function F({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactElement<{ id?: string; "aria-describedby"?: string }>;
}) {
  return (
    <Field label={label} hint={hint}>
      {({ id, describedBy }) => cloneElement(children, { id, "aria-describedby": describedBy })}
    </Field>
  );
}
