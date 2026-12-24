"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronRight, ExternalLink, Globe, Info } from "lucide-react";
import { PERMISSIONS, type StoreDomainView } from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  Dialog,
  Field,
  Input,
  PageHeader,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { domainStatus } from "@/components/domains/dns-records";
import { ApiError } from "@/lib/api-client";
import { useDomainAction, useDomainCheck, useDomains, usePlatformConfig } from "@/lib/platform";
import { useSession } from "@/lib/session";
import { useDebounced } from "@/lib/use-debounced";

/** "Connect existing domain": type it, see if it's registered (or where to buy it), then Next. */
function ConnectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const action = useDomainAction();
  const [hostname, setHostname] = useState("");
  const typed = useDebounced(
    hostname
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/[/?#].*$/, ""),
    450,
  );
  const check = useDomainCheck(typed).data;
  const fieldError =
    action.error instanceof ApiError
      ? (action.error.fields.find((f) => f.path === "hostname")?.message ?? action.error.message)
      : undefined;
  const close = () => {
    setHostname("");
    action.reset();
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Connect existing domain"
      className="w-[min(36rem,calc(100vw-2rem))]"
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="connect-domain"
            disabled={!hostname.trim()}
            loading={action.isPending}
          >
            Next
          </Button>
        </>
      }
    >
      <form
        id="connect-domain"
        onSubmit={(e) => {
          e.preventDefault();
          action.mutate(
            { kind: "add", hostname },
            {
              onSuccess: (res) => {
                const id = (res as { data: StoreDomainView }).data.id;
                toast.success("Domain added");
                close();
                router.push(`/admin/settings/domains/${id}`);
              },
            },
          );
        }}
      >
        <Field label="Domain" error={fieldError}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              autoFocus
              autoComplete="off"
              placeholder="example.com, shop.example.com"
              value={hostname}
              onChange={(e) => setHostname(e.target.value)}
            />
          )}
        </Field>
      </form>
      {check?.hostname === typed && check.registered === false && (
        <div className="mt-4 flex flex-col gap-3" aria-live="polite">
          <p className="flex items-center gap-2 rounded-lg bg-info-subtle px-3 py-2.5 text-sm text-info">
            <Info aria-hidden className="size-4 shrink-0" />
            Nobody owns this domain yet: it&apos;s available to buy.
          </p>
          <div className="flex flex-col gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{check.hostname.replace(/^www\./, "")}</p>
              <p className="text-sm text-fg-muted">
                Buy it at a domain registrar, then come back and connect it.
              </p>
            </div>
            <div className="flex gap-2">
              {check.buy.map((b, i) => (
                <Button key={b.name} asChild size="sm" variant={i === 0 ? "primary" : "secondary"}>
                  <a href={b.url} target="_blank" rel="noopener noreferrer">
                    Buy on {b.name}
                    <ExternalLink aria-hidden />
                  </a>
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}
      {check?.hostname === typed && check.registered && check.managed_by && (
        <p className="mt-3 text-sm text-fg-muted" aria-live="polite">
          Managed by {check.managed_by}
        </p>
      )}
    </Dialog>
  );
}

export default function DomainsPage() {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.STORE_SETTINGS_WRITE);
  const domains = useDomains();
  const config = usePlatformConfig();
  const [connecting, setConnecting] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Domains"
        description="Where customers find your store. Your primary domain is used in links, sitemaps and emails."
        primaryAction={
          canEdit && <Button onClick={() => setConnecting(true)}>Connect existing domain</Button>
        }
      />
      {!canEdit && (
        <Alert tone="info" title="View only">
          Your role can see domains but not change them.
        </Alert>
      )}

      <Card className="overflow-hidden">
        {domains.isError ? (
          <div className="p-4">
            <Alert tone="danger" title="Couldn't load domains">
              {domains.error.message}
            </Alert>
          </div>
        ) : !domains.data ? (
          <div className="p-4">
            <Skeleton className="h-16 w-full" />
          </div>
        ) : domains.data.length === 0 ? (
          <p className="p-4 text-sm text-fg-muted">
            No domains yet.{" "}
            {config.data?.edition === "self_hosted"
              ? "Point your domain at this server, then connect it."
              : "Connect a domain you own."}
          </p>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">Your domains</caption>
            <thead className="bg-surface-sunken text-left text-xs text-fg-muted">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Domain
                </th>
                <th scope="col" className="hidden w-64 px-4 py-2.5 font-medium sm:table-cell">
                  Status
                </th>
                <th scope="col" className="w-10">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {domains.data.map((d) => {
                const s = domainStatus(d);
                return (
                  <tr key={d.id} className="relative hover:bg-surface-sunken/60">
                    <td className="max-w-0 px-4 py-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <Globe aria-hidden className="size-4 shrink-0 text-fg-muted" />
                        <Link
                          href={`/admin/settings/domains/${d.id}`}
                          className="min-w-0 truncate font-medium after:absolute after:inset-0"
                        >
                          {d.hostname}
                        </Link>
                        {d.is_primary && <Badge>Primary</Badge>}
                      </div>
                      {/* Phones: the status under the name, not in a squeezed column. */}
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-6 sm:hidden">
                        <Badge tone={s.tone}>{s.label}</Badge>
                        {s.hint && <span className="text-xs text-warning">{s.hint}</span>}
                      </div>
                    </td>
                    <td className="hidden px-4 py-3 sm:table-cell">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={s.tone}>{s.label}</Badge>
                        {s.hint && <span className="text-xs text-warning">{s.hint}</span>}
                      </div>
                    </td>
                    <td className="pr-3 text-fg-muted">
                      <ChevronRight aria-hidden className="size-4" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <ConnectDialog open={connecting} onClose={() => setConnecting(false)} />
    </div>
  );
}
