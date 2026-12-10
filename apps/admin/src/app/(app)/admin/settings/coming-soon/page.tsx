"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PERMISSIONS, type StoreSummary } from "@cartforge/types";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { ApiError } from "@/lib/api-client";
import { useSession } from "@/lib/session";
import { useSaveComingSoon, useStaffStoreLink, useStoreSettings } from "@/lib/store";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";

type Draft = { enabled: boolean; password: string; launch_at: string };

/** ISO → the value a datetime-local input shows (the admin's own time zone). */
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const off = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
};

const toDraft = (s: StoreSummary): Draft => ({
  enabled: s.coming_soon.enabled,
  password: s.coming_soon.password ?? "",
  launch_at: toLocal(s.coming_soon.launch_at),
});

/** Settings → Coming soon: show shoppers a coming-soon page while the store is being set up. */
export default function ComingSoonSettingsPage() {
  const q = useStoreSettings();
  if (q.isError)
    return (
      <Alert tone="danger" title="Couldn't load settings">
        {q.error.message}
      </Alert>
    );
  if (!q.data) return <Skeleton className="h-96 w-full" />;
  return <ComingSoonForm key={q.data.id} store={q.data} />;
}

function ComingSoonForm({ store }: { store: StoreSummary }) {
  const toast = useToast();
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.STORE_SETTINGS_WRITE);
  const save = useSaveComingSoon();
  const staffLink = useStaffStoreLink();
  const [saved, setSaved] = useState(store);
  const [d, setD] = useState<Draft>(() => toDraft(store));
  useEffect(() => setD(toDraft(saved)), [saved]);
  const dirty = JSON.stringify(d) !== JSON.stringify(toDraft(saved));
  useUnsavedChangesGuard(dirty);

  const server: Record<string, string> = {};
  if (save.error instanceof ApiError)
    for (const f of save.error.fields) server[f.path] ??= f.message;
  const local: Record<string, string> = {};
  if (d.password.trim() && d.password.trim().length < 4)
    local.password = "Use at least 4 characters";
  const e = { ...server, ...local };

  const submit = () => {
    if (Object.keys(local).length) return toast.error("Check the highlighted fields.");
    save.mutate(
      {
        enabled: d.enabled,
        password: d.password.trim() || null,
        launch_at: d.launch_at ? new Date(d.launch_at).toISOString() : null,
      },
      {
        onSuccess: (next) => {
          setSaved(next);
          toast.success(
            next.coming_soon.enabled
              ? "Coming-soon page is on. Shoppers see it within a minute."
              : "Your store is open. Shoppers see it within a minute.",
          );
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

  const openStore = () =>
    staffLink.mutate(undefined, {
      onSuccess: (r) => window.open(r.url, "_blank", "noopener,noreferrer"),
      onError: (err) => toast.error(err.message),
    });

  const on = saved.coming_soon.enabled;

  return (
    <div className="flex flex-col gap-6 pb-24">
      <PageHeader
        title="Coming soon"
        description="Show shoppers a coming-soon page while you set up your store."
      />
      <Alert
        tone={on ? "warning" : "info"}
        title={on ? "Your store is closed to shoppers" : "Your store is open"}
      >
        {on
          ? "Shoppers see the coming-soon page on every page of your store. You can still see the store with the button below or the password."
          : "Shoppers see your store as normal."}
      </Alert>

      <fieldset disabled={!canEdit || save.isPending} className="flex min-w-0 flex-col gap-6">
        <Card>
          <CardHeader title="Coming-soon page" />
          <CardBody className="flex flex-col gap-5">
            <Toggle
              label="Show the coming-soon page"
              description="Every page of your store shows the coming-soon page instead, and search engines don't list it."
              checked={d.enabled}
              onChange={(v) => setD((x) => ({ ...x, enabled: v }))}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Opening date"
                hint="Optional. Shows a countdown on the page. The page stays on until you turn it off."
                error={e.launch_at}
              >
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    type="datetime-local"
                    aria-describedby={describedBy}
                    invalid={invalid}
                    value={d.launch_at}
                    onChange={(ev) => setD((x) => ({ ...x, launch_at: ev.target.value }))}
                  />
                )}
              </Field>
              <Field
                label="Password"
                hint="Optional. People with the password can see the store, e.g. friends testing it. Changing it signs them out."
                error={e.password}
              >
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    autoComplete="off"
                    aria-describedby={describedBy}
                    invalid={invalid}
                    placeholder="No password"
                    value={d.password}
                    onChange={(ev) => setD((x) => ({ ...x, password: ev.target.value }))}
                  />
                )}
              </Field>
            </div>
          </CardBody>
        </Card>
      </fieldset>

      <Card>
        <CardHeader
          title="Look of the page"
          description="Heading, text, image, layout, email signup and social links are set in your theme."
        />
        <CardBody className="flex flex-wrap gap-3">
          <Link
            href="/admin/online-store/themes"
            className="inline-flex h-9 items-center rounded-md border border-border px-3 text-sm font-medium hover:bg-surface-sunken"
          >
            Edit in Customize → Theme settings → Coming soon page
          </Link>
          <Button variant="secondary" onClick={openStore} disabled={staffLink.isPending}>
            {staffLink.isPending ? "Opening…" : "Open the store past the page"}
          </Button>
        </CardBody>
        <CardBody className="pt-0 text-xs text-fg-muted">
          Signups from the page are added to Customers with email marketing on and the tag
          “coming-soon”.
        </CardBody>
      </Card>

      {canEdit && dirty && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur lg:pl-[calc(var(--cf-sidebar-width)+1rem)]">
          <div className="mx-auto flex max-w-(--cf-content-max) items-center justify-between gap-3">
            <p className="text-sm text-fg-muted">Unsaved changes</p>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setD(toDraft(saved))}>
                Discard
              </Button>
              <Button onClick={submit} disabled={save.isPending}>
                {save.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
