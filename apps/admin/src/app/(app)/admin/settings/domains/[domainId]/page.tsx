"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, ChevronDown, ExternalLink, Mail } from "lucide-react";
import { PERMISSIONS, type StoreDomainView } from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Menu,
  Skeleton,
  cn,
  useToast,
} from "@cartforge/ui";
import {
  RecordsTable,
  Step,
  domainStatus,
  emailWaiting,
  type DnsRecord,
} from "@/components/domains/dns-records";
import { useBreadcrumbTitle } from "@/lib/breadcrumbs";
import { formatDate } from "@/lib/format";
import { useDomainAction, useDomainConnect, useDomains } from "@/lib/platform";
import { useSession } from "@/lib/session";

/** A provider's one-click button, the way Shopify shows GoDaddy's. */
function ConnectAutomatically({
  provider,
  url,
  text,
}: {
  provider: string;
  url: string;
  text: string;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{provider}</p>
        <p className="text-sm text-fg-muted">{text}</p>
      </div>
      <Button asChild className="w-full sm:w-auto">
        <a href={url}>Connect automatically</a>
      </Button>
    </div>
  );
}

function AlreadySet({ records }: { records: DnsRecord[] }) {
  if (records.length === 0) return null;
  return (
    <p className="mt-2 text-sm text-fg-muted">
      ✓ {records.length === 1 ? "1 record is" : `${records.length} records are`} already right:{" "}
      {records.map((r) => `${r.type} ${r.host}`).join(", ")}.
    </p>
  );
}

/** "Log in to GoDaddy": where the records are changed, or the usual providers' help. */
function WhereToChange({
  managedBy,
  dnsUrl,
  zone,
}: {
  managedBy?: string | null;
  dnsUrl?: string | null;
  zone: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border px-4 py-3">
      <span className="min-w-0 flex-1 truncate font-medium">
        {managedBy ?? "Your domain provider"}
      </span>
      {dnsUrl ? (
        <Button asChild size="sm" variant="secondary">
          <a href={dnsUrl} target="_blank" rel="noopener noreferrer">
            Log in
            <ExternalLink aria-hidden />
          </a>
        </Button>
      ) : (
        <span className="text-sm text-fg-muted">where you bought {zone}</span>
      )}
    </div>
  );
}

function WebsiteSetup({ d, canEdit }: { d: StoreDomainView; canEdit: boolean }) {
  const toast = useToast();
  const action = useDomainAction();
  const pending = d.status === "pending";
  const connect = useDomainConnect(d.id, canEdit && d.kind === "custom").data;
  const auto = pending && connect?.available && connect.url && connect.provider ? connect : null;
  const [manual, setManual] = useState(false);
  const website = d.dns.filter((r) => r.group === "website");
  const todo = website.filter((r) => !r.ok);
  const done = website.filter((r) => r.ok);
  const sample = website[0];
  const zone = sample
    ? sample.host === "@"
      ? sample.name
      : sample.name.slice(sample.host.length + 1)
    : d.hostname;
  const provider = connect?.managed_by ?? connect?.provider ?? null;
  const showManual = pending && (!auto || manual);

  return (
    <Card className="p-4 sm:p-6">
      <ol className="flex flex-col gap-6">
        <Step
          done={!pending}
          title={
            pending
              ? `Configure DNS records${provider ? ` on ${provider}` : ""}`
              : "DNS records configured"
          }
        >
          {pending && (
            <div className="flex flex-col gap-3">
              {auto && (
                <>
                  <ConnectAutomatically
                    provider={auto.provider!}
                    url={auto.url!}
                    text={
                      auto.covers_email
                        ? "Quick and secure way to connect your store and its emails"
                        : "Quick and secure way to connect with ShopsYard"
                    }
                  />
                  <button
                    type="button"
                    className="ml-auto inline-flex items-center gap-1 text-sm font-medium"
                    aria-expanded={manual}
                    onClick={() => setManual((m) => !m)}
                  >
                    Manual setup
                    <ChevronDown
                      aria-hidden
                      className={cn("size-4 transition-transform", manual && "rotate-180")}
                    />
                  </button>
                </>
              )}
              {showManual && (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <p className="text-sm">
                      1. Log in to {provider ?? "your domain provider"} and open DNS management for{" "}
                      <span className="font-medium">{zone}</span>
                    </p>
                    <WhereToChange managedBy={provider} dnsUrl={connect?.dns_url} zone={zone} />
                  </div>
                  <div className="flex flex-col gap-2">
                    <p className="text-sm">
                      2.{" "}
                      {todo.some((r) => r.current?.length)
                        ? "Update these records"
                        : "Add these records"}
                      {todo.some((r) => r.type === "A") && (
                        <span className="text-fg-muted"> (remove any other A record on @)</span>
                      )}
                    </p>
                    {todo.length > 0 ? (
                      <RecordsTable
                        records={todo}
                        caption={`Records to update for ${d.hostname}`}
                        mode="update"
                      />
                    ) : (
                      <p className="text-sm text-success">
                        All records are right. Choose “I updated DNS records” to finish.
                      </p>
                    )}
                    <AlreadySet records={done} />
                  </div>
                  {d.last_error && <p className="text-sm text-warning">{d.last_error}</p>}
                  {canEdit && (
                    <Button
                      variant="secondary"
                      className="self-end"
                      loading={action.isPending}
                      onClick={() =>
                        action.mutate(
                          { kind: "verify", id: d.id },
                          {
                            onSuccess: () => toast.success("Domain connected"),
                            onError: (err) => toast.error(err.message),
                          },
                        )
                      }
                    >
                      I updated DNS records
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </Step>
        <Step
          done={!pending}
          muted
          title={pending ? "DNS propagation" : "Customers can reach your store here"}
        >
          {pending && (
            <p className="text-sm text-fg-muted">
              Changes usually show within minutes, sometimes up to 48 hours.
            </p>
          )}
        </Step>
        <Step
          done={!pending}
          muted
          title={pending ? "Secure connection (HTTPS) not set up yet" : "Secure connection (HTTPS)"}
        >
          {!pending && (
            <p className="text-sm text-fg-muted">
              The certificate is issued automatically on the first visit.
            </p>
          )}
        </Step>
      </ol>
    </Card>
  );
}

function EmailSetup({ d, canEdit }: { d: StoreDomainView; canEdit: boolean }) {
  const toast = useToast();
  const action = useDomainAction();
  const e = d.email;
  const waiting = emailWaiting(d);
  const connect = useDomainConnect(d.id, canEdit && waiting).data;
  // Once the website is connected, the one-click link is the email template's.
  const auto =
    waiting && d.status === "active" && connect?.available && connect.url && connect.provider
      ? connect
      : null;
  const [manual, setManual] = useState(false);
  if (!e) return null;
  const records = d.dns.filter((r) => r.group === "dkim" || r.group === "sending");
  const todo = records.filter((r) => r.status !== "verified");
  const done = records.filter((r) => r.status === "verified");
  const dmarc = d.dns.filter((r) => r.group === "dmarc");
  const [tone, label] =
    e.status === "verified"
      ? (["success", "Sending from your domain"] as const)
      : waiting
        ? (["warning", "Needs setup"] as const)
        : (["neutral", "Not used for email"] as const);

  return (
    <section className="flex flex-col gap-3" aria-labelledby="store-emails">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="store-emails" className="text-base font-semibold">
          Store emails
        </h2>
        <Badge>Optional</Badge>
      </div>
      <Card className="p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Mail aria-hidden className="size-4 text-fg-muted" />
          <Badge tone={tone}>{label}</Badge>
          {e.sending_from && (
            <span className="min-w-0 break-all text-fg-muted">
              Customers see <span className="font-mono text-fg">{e.sending_from}</span>
            </span>
          )}
        </div>
        {e.note && <p className="mt-2 text-sm text-fg-muted">{e.note}</p>}
        {waiting && (
          <div className="mt-4 flex flex-col gap-3">
            <p className="text-sm text-fg-muted">
              Send order confirmations and shipping updates from your own address. Your inbox
              isn&apos;t changed.
            </p>
            {auto && (
              <>
                <ConnectAutomatically
                  provider={auto.provider!}
                  url={auto.url!}
                  text="Adds the email records for you"
                />
                <button
                  type="button"
                  className="ml-auto inline-flex items-center gap-1 text-sm font-medium"
                  aria-expanded={manual}
                  onClick={() => setManual((m) => !m)}
                >
                  Manual setup
                  <ChevronDown
                    aria-hidden
                    className={cn("size-4 transition-transform", manual && "rotate-180")}
                  />
                </button>
              </>
            )}
            {(!auto || manual) && (
              <>
                {todo.length > 0 && (
                  <RecordsTable
                    records={todo}
                    caption={`Email records for ${d.hostname}`}
                    mode="add"
                  />
                )}
                <AlreadySet records={done} />
                {dmarc.length > 0 && (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-fg-muted">
                      Recommended: DMARC, keeps your emails out of spam
                    </summary>
                    <div className="mt-2">
                      <RecordsTable records={dmarc} caption="DMARC record" mode="add" />
                      <p className="mt-1 text-xs text-fg-muted">
                        Skip it if your domain already has a _dmarc record. On Cloudflare, set email
                        records to DNS only (grey cloud).
                      </p>
                    </div>
                  </details>
                )}
                {canEdit && (
                  <Button
                    variant="secondary"
                    className="self-end"
                    loading={action.isPending}
                    onClick={() =>
                      action.mutate(
                        { kind: "verify", id: d.id },
                        {
                          onSuccess: () => toast.success("Email records checked"),
                          onError: (err) => toast.error(err.message),
                        },
                      )
                    }
                  >
                    Check email records
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </Card>
    </section>
  );
}

export default function DomainPage() {
  const { domainId } = useParams<{ domainId: string }>();
  const router = useRouter();
  const toast = useToast();
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.STORE_SETTINGS_WRITE);
  const domains = useDomains();
  const action = useDomainAction();
  const [removing, setRemoving] = useState(false);
  const d = domains.data?.find((x) => x.id === domainId);
  const connect = useDomainConnect(domainId, canEdit && d?.kind === "custom").data;
  useBreadcrumbTitle(d?.hostname);

  // Back from the DNS provider's approval page (Domain Connect): check the records right away.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (!sp.has("domain_connect") || !canEdit) return;
    const declined = sp.get("error");
    window.history.replaceState(null, "", window.location.pathname);
    if (declined) {
      toast.error("The records weren't added. Try again, or use Manual setup.");
      return;
    }
    action.mutate(
      { kind: "verify", id: domainId },
      {
        onSuccess: () => toast.success("Your DNS provider added the records. Domain connected"),
        onError: () =>
          toast.success(
            "Your DNS provider added the records. They can take a few minutes to show up.",
          ),
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on the way back
  }, [canEdit]);

  if (domains.isError)
    return (
      <Alert tone="danger" title="Couldn't load the domain">
        {domains.error.message}
      </Alert>
    );
  if (!domains.data) return <Skeleton className="h-64 w-full" />;
  if (!d)
    return (
      <Alert tone="warning" title="Domain not found">
        It may have been removed. <Link href="/admin/settings/domains">Back to domains</Link>
      </Alert>
    );

  const status = domainStatus(d);
  const sub = [
    d.kind === "platform"
      ? "Platform address"
      : connect?.managed_by && `Managed by ${connect.managed_by}`,
    d.kind === "custom" && `Added on ${formatDate(d.created_at)}`,
  ].filter(Boolean);
  const menu = [
    ...(d.status === "active" && !d.is_primary
      ? [
          {
            label: "Make primary",
            onSelect: () =>
              action.mutate(
                { kind: "primary", id: d.id },
                {
                  onSuccess: () => toast.success("Primary domain changed"),
                  onError: (err) => toast.error(err.message),
                },
              ),
          },
        ]
      : []),
    ...(d.kind === "custom"
      ? [{ label: "Remove domain", destructive: true, onSelect: () => setRemoving(true) }]
      : []),
  ];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="sm" aria-label="Back to domains">
          <Link href="/admin/settings/domains">
            <ArrowLeft aria-hidden />
            Domains
          </Link>
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          {d.status === "active" && (
            <Button asChild variant="secondary" size="sm">
              <a href={`https://${d.hostname}`} target="_blank" rel="noopener noreferrer">
                View
                <ExternalLink aria-hidden />
              </a>
            </Button>
          )}
          {canEdit && menu.length > 0 && (
            <Menu
              label="Domain settings"
              trigger={
                <span className="inline-flex items-center gap-1 text-sm font-medium">
                  Domain settings
                  <ChevronDown aria-hidden className="size-4" />
                </span>
              }
              triggerClassName="h-8 w-auto whitespace-nowrap rounded-md border border-border-strong bg-surface px-3 text-fg"
              items={menu}
            />
          )}
        </div>
      </div>

      <div className="min-w-0">
        <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xl font-bold tracking-tight">
          <span className="min-w-0 break-all">{d.hostname}</span>
          <Badge tone={status.tone}>{status.label}</Badge>
          {d.is_primary && <Badge>Primary</Badge>}
        </h1>
        {sub.length > 0 && <p className="mt-1 text-sm text-fg-muted">{sub.join(" · ")}</p>}
      </div>

      {d.kind === "custom" && <WebsiteSetup d={d} canEdit={canEdit} />}
      {d.kind === "platform" && (
        <Card className="p-4 text-sm text-fg-muted sm:p-6">
          Your store&apos;s free address. It always works, also after you connect your own domain.
        </Card>
      )}
      {d.kind === "custom" && <EmailSetup d={d} canEdit={canEdit} />}

      <ConfirmDialog
        open={removing}
        title={`Remove ${d.hostname}?`}
        description="Customers using this address won't reach your store anymore."
        confirmLabel="Remove"
        destructive
        pending={action.isPending}
        onClose={() => setRemoving(false)}
        onConfirm={() =>
          action.mutate(
            { kind: "remove", id: d.id },
            {
              onSuccess: () => {
                toast.success("Domain removed");
                router.push("/admin/settings/domains");
              },
              onError: (err) => toast.error(err.message),
            },
          )
        }
      />
    </div>
  );
}
