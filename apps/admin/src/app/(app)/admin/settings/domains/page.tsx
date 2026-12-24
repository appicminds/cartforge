"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Globe, Mail, Trash2 } from "lucide-react";
import { PERMISSIONS, type StoreDomainView } from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Field,
  Input,
  PageHeader,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { useDomainAction, useDomainConnect, useDomains, usePlatformConfig } from "@/lib/platform";
import { useSession } from "@/lib/session";

/** The email records still need adding (or the provider hasn't found them yet). */
const emailWaiting = (d: StoreDomainView) =>
  !!d.email && ["not_started", "pending", "failed"].includes(d.email.status);

type DnsRecord = StoreDomainView["dns"][number];

/** Where to add records at the providers most merchants use. */
const DNS_HELP = [
  { name: "GoDaddy", href: "https://www.godaddy.com/help/add-a-txt-record-19232" },
  {
    name: "Namecheap",
    href: "https://www.namecheap.com/support/knowledgebase/article.aspx?id=434/2237/how-do-i-set-up-host-records-for-a-domain/",
  },
  {
    name: "Cloudflare",
    href: "https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/",
  },
];

const GROUPS: { id: DnsRecord["group"]; title: string; text: string; optional?: boolean }[] = [
  {
    id: "website",
    title: "Website",
    text: "Proves the domain is yours and sends visitors to your store.",
  },
  {
    id: "dkim",
    title: "Sign your emails (DKIM)",
    text: "Shows inboxes your emails really are from you.",
  },
  {
    id: "sending",
    title: "Allow sending (SPF)",
    text: "Lets ShopsYard send emails as your domain, and receive the ones that bounce.",
  },
  {
    id: "dmarc",
    title: "DMARC",
    text: "Keeps your store's emails out of spam. Skip it if your domain already has a _dmarc record.",
    optional: true,
  },
];

/** p=MIGfMA0…IDAQAB: long values (DKIM keys) shortened on screen; copying gives all of it. */
const shorten = (v: string, max = 56) =>
  v.length > max
    ? `${v.slice(0, Math.ceil(max / 2) - 4)}…${v.slice(-(Math.floor(max / 2) - 4))}`
    : v;

function CopyText({ text, label, show }: { text: string; label: string; show?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
      <span className="truncate font-mono" title={text}>
        {show ?? text}
      </span>
      <button
        type="button"
        className="shrink-0 rounded p-0.5 text-fg-muted hover:bg-surface-sunken hover:text-fg"
        aria-label={copied ? `${label} copied` : `Copy ${label}`}
        onClick={() => {
          void navigator.clipboard?.writeText(text);
          setCopied(true);
        }}
      >
        {copied ? (
          <Check aria-hidden className="size-3.5 text-success" />
        ) : (
          <Copy aria-hidden className="size-3.5" />
        )}
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </span>
  );
}

function StatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return null;
  if (status === "verified") return <Badge tone="success">Verified</Badge>;
  if (status === "failed") return <Badge tone="danger">Not found</Badge>;
  return <Badge tone="warning">Waiting</Badge>;
}

function RecordGroup({
  hostname,
  title,
  text,
  optional,
  records,
}: {
  hostname: string;
  title: string;
  text: string;
  optional?: boolean;
  records: DnsRecord[];
}) {
  const statuses = records.map((r) => r.status).filter(Boolean);
  const all =
    statuses.length === 0
      ? null
      : statuses.every((s) => s === "verified")
        ? "verified"
        : statuses.some((s) => s === "failed")
          ? "failed"
          : "pending";
  const priority = records.some((r) => r.priority != null);
  return (
    <section className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-medium">{title}</h4>
        {optional && <span className="text-xs text-fg-muted">(Recommended)</span>}
        <span className="ml-auto">
          <StatusBadge status={all} />
        </span>
      </div>
      <p className="text-xs text-fg-muted">{text}</p>
      {/* Phones: one card per record, so the long values have room. */}
      <ul className="mt-2 divide-y divide-border rounded-lg border border-border text-xs sm:hidden">
        {records.map((r) => (
          <li key={r.type + r.name} className="space-y-1.5 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className="font-mono font-medium">{r.type}</span>
              {r.priority != null && <span className="text-fg-muted">Priority {r.priority}</span>}
              <span className="text-fg-muted">TTL Auto</span>
              <span className="ml-auto">
                <StatusBadge status={r.status} />
              </span>
            </div>
            <div className="flex min-w-0 gap-2">
              <span className="w-12 shrink-0 text-fg-muted">Name</span>
              <CopyText text={r.host} label={`${r.type} name ${r.host}`} />
            </div>
            <div className="flex min-w-0 gap-2">
              <span className="w-12 shrink-0 text-fg-muted">Value</span>
              <CopyText text={r.value} show={shorten(r.value, 30)} label={`${r.type} value`} />
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-2 hidden overflow-x-auto rounded-lg border border-border sm:block">
        <table className="w-full table-fixed text-left text-xs">
          <caption className="sr-only">
            {title} records for {hostname}
          </caption>
          <colgroup>
            <col className="w-20" />
            <col className="w-48" />
            <col />
            <col className="w-16" />
            {priority && <col className="w-20" />}
            <col className="w-24" />
          </colgroup>
          <thead className="bg-surface-sunken text-fg-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Type</th>
              <th className="px-3 py-2 font-medium">Name</th>
              <th className="px-3 py-2 font-medium">Value</th>
              <th className="px-3 py-2 font-medium">
                <abbr title="Time to live: leave your provider's default">TTL</abbr>
              </th>
              {priority && <th className="px-3 py-2 font-medium">Priority</th>}
              <th className="px-3 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.type + r.name} className="border-t border-border align-middle">
                <td className="px-3 py-2.5 font-mono">{r.type}</td>
                <td className="px-3 py-2.5">
                  <CopyText text={r.host} label={`${r.type} name ${r.host}`} />
                </td>
                <td className="px-3 py-2.5">
                  <CopyText text={r.value} show={shorten(r.value)} label={`${r.type} value`} />
                </td>
                <td className="px-3 py-2.5 text-fg-muted">Auto</td>
                {priority && <td className="px-3 py-2.5 font-mono">{r.priority ?? ""}</td>}
                <td className="px-3 py-2.5">
                  <StatusBadge status={r.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Email, at a glance: where store emails come from now, and what to do next. */
function EmailSummary({ d }: { d: StoreDomainView }) {
  const e = d.email;
  if (!e) return null;
  const tone =
    e.status === "verified" ? "success" : e.status === "other_email" ? "neutral" : "warning";
  const label =
    e.status === "verified"
      ? "Sending from your domain"
      : e.status === "other_email"
        ? "Not used for email"
        : "Waiting for DNS";
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-surface-sunken px-3 py-2 text-sm">
      <Mail aria-hidden className="size-4 text-fg-muted" />
      <span className="font-medium">Store emails</span>
      <Badge tone={tone}>{label}</Badge>
      {e.sending_from && (
        <span className="text-fg-muted">
          Customers see <span className="font-mono text-fg">{e.sending_from}</span>
        </span>
      )}
      {e.note && <p className="w-full text-fg-muted">{e.note}</p>}
    </div>
  );
}

/** The DNS provider adds the records itself after the merchant approves there (Domain Connect). */
function ConnectAutomatically({
  provider,
  url,
  email,
}: {
  provider: string;
  url: string;
  email: boolean;
}) {
  return (
    <div className="mb-4 flex flex-col gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4 sm:flex-row sm:items-center">
      <div className="flex-1">
        <p className="font-medium">Connect automatically with {provider}</p>
        <p className="text-sm text-fg-muted">
          {provider} adds the {email ? "website and email records" : "records"} for you: sign in
          there and approve. Nothing to copy, and it takes a minute.
        </p>
      </div>
      <Button asChild>
        <a href={url}>Connect with {provider}</a>
      </Button>
    </div>
  );
}

function DomainSetup({ d, canEdit }: { d: StoreDomainView; canEdit: boolean }) {
  const sitePending = d.status === "pending";
  const connect = useDomainConnect(d.id, canEdit && d.kind === "custom").data;
  const auto = connect?.available && connect.url && connect.provider ? connect : null;
  const groups = GROUPS.map((g) => ({
    ...g,
    records: d.dns.filter((r) => r.group === g.id && (g.id !== "website" || sitePending)),
  })).filter((g) => g.records.length > 0);
  if (groups.length === 0) return null;
  // The part of every name the provider adds itself: "send.brand.com" − "send".
  const sample = groups[0]!.records[0]!;
  const zone =
    sample.host === "@" ? sample.name : sample.name.slice(sample.host.length + 1) || d.hostname;
  return (
    <div className="mt-3 rounded-lg border border-border p-4">
      {auto && (
        <>
          <ConnectAutomatically
            provider={auto.provider!}
            url={auto.url!}
            email={auto.covers_email}
          />
          <p className="mb-2 text-sm font-medium">Or add the records yourself:</p>
        </>
      )}
      <ol className="space-y-1 text-sm text-fg-muted">
        <li>
          <strong className="text-fg">1.</strong> Open the <strong>DNS</strong> settings where you
          bought the domain:{" "}
          {DNS_HELP.map((h, i) => (
            <span key={h.name}>
              {i > 0 && ", "}
              <a
                className="inline-flex items-center gap-0.5 text-primary underline-offset-2 hover:underline"
                href={h.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {h.name}
                <ExternalLink aria-hidden className="size-3" />
              </a>
            </span>
          ))}
          …
        </li>
        <li>
          <strong className="text-fg">2.</strong> Add each record below, with the name exactly as
          shown: your provider adds <span className="font-mono">.{zone}</span> itself. Leave TTL at
          your provider&apos;s default (Auto). Remove any other A or CNAME record with the same
          name. Keep your MX records: your inbox stays as it is.
        </li>
        <li>
          <strong className="text-fg">3.</strong> Choose{" "}
          <strong>{sitePending ? "Verify" : "Check email records"}</strong>. Changes can take a few
          minutes, sometimes up to 48 hours.
        </li>
      </ol>
      {d.last_error && sitePending && <p className="mt-2 text-sm text-warning">{d.last_error}</p>}
      {groups.map((g) => (
        <RecordGroup
          key={g.id}
          hostname={d.hostname}
          title={g.title}
          text={g.text}
          optional={g.optional}
          records={g.records}
        />
      ))}
    </div>
  );
}

export default function DomainsPage() {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.STORE_SETTINGS_WRITE);
  const domains = useDomains();
  const config = usePlatformConfig();
  const action = useDomainAction();
  const toast = useToast();
  const [hostname, setHostname] = useState("");
  const [removing, setRemoving] = useState<StoreDomainView | null>(null);
  const fieldError =
    action.error instanceof ApiError && action.variables?.kind === "add"
      ? (action.error.fields.find((f) => f.path === "hostname")?.message ?? action.error.message)
      : undefined;

  // Back from the DNS provider's approval page (Domain Connect): check the records right away.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const id = sp.get("domain_connect");
    if (!id || !canEdit) return;
    const declined = sp.get("error");
    window.history.replaceState(null, "", window.location.pathname);
    if (declined) {
      toast.error("The records weren't added. Try again, or add them yourself below.");
      return;
    }
    action.mutate(
      { kind: "verify", id },
      {
        onSuccess: () => toast.success("Your DNS provider added the records. Domain connected"),
        onError: () =>
          toast.success(
            "Your DNS provider added the records. They can take a few minutes to show: choose Verify shortly.",
          ),
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on the way back
  }, [canEdit]);

  const run = (a: Parameters<typeof action.mutate>[0], ok: string) =>
    action.mutate(a, {
      onSuccess: () => toast.success(ok),
      onError: (err) => a.kind !== "add" && toast.error(err.message),
    });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Domains"
        description="Where customers find your store. Your primary domain is used in links, sitemaps and order emails."
      />
      {!canEdit && (
        <Alert tone="info" title="View only">
          Your role can see domains but not change them.
        </Alert>
      )}

      <Card>
        <CardHeader title="Your domains" />
        <CardBody>
          {domains.isError ? (
            <Alert tone="danger" title="Couldn't load domains">
              {domains.error.message}
            </Alert>
          ) : !domains.data ? (
            <Skeleton className="h-24 w-full" />
          ) : domains.data.length === 0 ? (
            <p className="text-sm text-fg-muted">
              No domains yet.{" "}
              {config.data?.edition === "self_hosted"
                ? "Point your domain at this server, then add it below."
                : "Connect a domain you own below."}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {domains.data.map((d) => (
                <li key={d.id} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Globe aria-hidden className="size-4 text-fg-muted" />
                    <span className="font-medium">{d.hostname}</span>
                    {d.is_primary && <Badge tone="primary">Primary</Badge>}
                    {d.kind === "platform" && <Badge>Platform address</Badge>}
                    <Badge tone={d.status === "active" ? "success" : "warning"}>
                      {d.status === "active" ? "Connected" : "Waiting for DNS"}
                    </Badge>
                    <div className="ml-auto flex gap-2">
                      {d.status === "active" && (
                        <Button asChild size="sm" variant="ghost">
                          <a
                            href={`https://${d.hostname}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Visit
                          </a>
                        </Button>
                      )}
                      {canEdit && (d.status === "pending" || emailWaiting(d)) && (
                        <Button
                          size="sm"
                          loading={action.isPending && action.variables?.kind === "verify"}
                          onClick={() =>
                            run(
                              { kind: "verify", id: d.id },
                              d.status === "pending" ? "Domain connected" : "Records checked",
                            )
                          }
                        >
                          {d.status === "pending" ? "Verify" : "Check email records"}
                        </Button>
                      )}
                      {canEdit && d.status === "active" && !d.is_primary && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            run({ kind: "primary", id: d.id }, "Primary domain changed")
                          }
                        >
                          Make primary
                        </Button>
                      )}
                      {canEdit && d.kind === "custom" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove ${d.hostname}`}
                          onClick={() => setRemoving(d)}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      )}
                    </div>
                  </div>
                  <EmailSummary d={d} />
                  {(d.status === "pending" || emailWaiting(d)) && (
                    <DomainSetup d={d} canEdit={canEdit} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {canEdit && (
        <Card>
          <CardHeader
            title="Connect a domain"
            description="Use a domain you already own, like yourbrand.com. www.yourbrand.com works too, automatically."
          />
          <CardBody>
            <form
              className="flex flex-col gap-3 sm:flex-row sm:items-start"
              onSubmit={(e) => {
                e.preventDefault();
                action.mutate(
                  { kind: "add", hostname },
                  {
                    onSuccess: () => {
                      toast.success("Domain added — now add the DNS records");
                      setHostname("");
                    },
                  },
                );
              }}
            >
              <div className="flex-1">
                <Field label="Domain" error={fieldError}>
                  {({ id, describedBy, invalid }) => (
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      invalid={invalid}
                      placeholder="yourbrand.com"
                      value={hostname}
                      onChange={(e) => setHostname(e.target.value)}
                    />
                  )}
                </Field>
              </div>
              <Button
                type="submit"
                className="sm:mt-6"
                disabled={!hostname.trim()}
                loading={action.isPending && action.variables?.kind === "add"}
              >
                Add domain
              </Button>
            </form>
          </CardBody>
        </Card>
      )}

      <ConfirmDialog
        open={removing !== null}
        title={`Disconnect ${removing?.hostname ?? "domain"}?`}
        description="Customers using this address won't reach your store anymore."
        confirmLabel="Disconnect"
        destructive
        pending={action.isPending}
        onClose={() => setRemoving(null)}
        onConfirm={() =>
          removing &&
          action.mutate(
            { kind: "remove", id: removing.id },
            {
              onSuccess: () => {
                toast.success("Domain disconnected");
                setRemoving(null);
              },
              onError: (err) => toast.error(err.message),
            },
          )
        }
      />
    </div>
  );
}
