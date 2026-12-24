"use client";

import { Copy } from "lucide-react";
import type { EmailDomainView } from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { useEmailDomain, useEmailDomainAction } from "@/lib/store";

const STATUS: Record<
  EmailDomainView["status"],
  { label: string; tone: "success" | "warning" | "danger" | "neutral" }
> = {
  none: { label: "Not set up", tone: "neutral" },
  not_started: { label: "Waiting for DNS records", tone: "warning" },
  pending: { label: "Checking DNS records", tone: "warning" },
  verified: { label: "Verified", tone: "success" },
  failed: { label: "Records not found", tone: "danger" },
  unavailable: { label: "Not available", tone: "neutral" },
};

function Records({ v }: { v: EmailDomainView }) {
  const toast = useToast();
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">DNS records for {v.domain}</caption>
        <thead className="bg-surface-sunken text-fg-muted">
          <tr>
            <th className="px-3 py-2 font-medium">Type</th>
            <th className="px-3 py-2 font-medium">Name</th>
            <th className="px-3 py-2 font-medium">Value</th>
            <th className="px-3 py-2 font-medium">Priority</th>
            <th className="px-3 py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {v.records.map((r) => (
            <tr key={r.type + r.name + r.value} className="border-t border-border align-top">
              <td className="px-3 py-2 font-mono">{r.type}</td>
              <td className="break-all px-3 py-2 font-mono">{r.name}</td>
              <td className="break-all px-3 py-2 font-mono">
                <span>{r.value}</span>
                <button
                  type="button"
                  className="ml-2 inline-flex align-middle text-fg-muted hover:text-fg"
                  aria-label={`Copy ${r.type} ${r.name} value`}
                  onClick={() => {
                    void navigator.clipboard?.writeText(r.value);
                    toast.success("Copied");
                  }}
                >
                  <Copy aria-hidden className="size-3.5" />
                </button>
              </td>
              <td className="px-3 py-2 font-mono">{r.priority ?? ""}</td>
              <td className="px-3 py-2 text-fg-muted">
                {r.status === "verified" ? "Found" : "Not yet"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Settings → General: the address store emails (order confirmations, review requests…)
 * come from. The store email once its domain is verified, else the platform's address in
 * the store's name, with replies going to the store email.
 */
export function EmailSenderCard({ canEdit }: { canEdit: boolean }) {
  const q = useEmailDomain();
  const act = useEmailDomainAction();
  const toast = useToast();
  const run = (a: "start" | "check" | "stop", done: (v: EmailDomainView) => string) =>
    act.mutate(a, {
      onSuccess: (v) => toast.success(done(v)),
      onError: (e) => toast.error(e instanceof ApiError ? e.message : "Something went wrong."),
    });
  const v = q.data;
  return (
    <Card>
      <CardHeader
        title="Email sender"
        description="Who order emails and other store emails come from."
      />
      <CardBody className="flex flex-col gap-4">
        {!v ? (
          <Skeleton className="h-16" />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-fg-muted">Customers see emails from</p>
                <p className="break-all font-medium" data-testid="email-sending-from">
                  {v.sending_from ?? "—"}
                </p>
              </div>
              {v.domain && <Badge tone={STATUS[v.status].tone}>{STATUS[v.status].label}</Badge>}
            </div>

            {v.status === "verified" ? (
              <Alert tone="success">
                Emails come from {v.contact_email}. Any address on {v.domain} works: change the
                store email above to use another.
              </Alert>
            ) : v.status === "unavailable" ? (
              <Alert tone="info">
                {v.reason} Until then, replies to store emails still go to your store email.
              </Alert>
            ) : v.status === "none" ? (
              <div className="flex flex-col gap-3 text-sm">
                <p>
                  Send from <strong>{v.contact_email}</strong> instead: add a few DNS records to{" "}
                  {v.domain} at the company you bought the domain from, and we&apos;ll check them.
                  Until then, emails come from the address above with replies going to your store
                  email.
                </p>
                {canEdit && (
                  <div>
                    <Button
                      type="button"
                      disabled={act.isPending}
                      onClick={() => run("start", () => "Now add the DNS records below")}
                    >
                      Send from my domain
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-3 text-sm">
                <p>
                  Add these records to <strong>{v.domain}</strong> at the company you bought the
                  domain from (GoDaddy, Namecheap, Cloudflare…), then press “Check now”. Records can
                  take up to a few hours to show up.
                </p>
                <Records v={v} />
                {canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      disabled={act.isPending}
                      onClick={() =>
                        run("check", (r) =>
                          r.status === "verified"
                            ? `Verified: emails now come from ${r.contact_email}`
                            : "Not found yet. Records can take a few hours — try again later.",
                        )
                      }
                    >
                      Check now
                    </Button>
                  </div>
                )}
              </div>
            )}

            {canEdit && v.domain && v.status !== "none" && v.status !== "unavailable" && (
              <div>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={act.isPending}
                  onClick={() => run("stop", () => "Emails come from the platform address again")}
                >
                  Stop sending from {v.domain}
                </Button>
              </div>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}
