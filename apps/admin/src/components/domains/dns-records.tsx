"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Check, Copy } from "lucide-react";
import type { StoreDomainView } from "@cartforge/types";
import { Badge, cn } from "@cartforge/ui";

export type DnsRecord = StoreDomainView["dns"][number];

/** The email records still need adding (or the email service hasn't found them yet). */
export const emailWaiting = (d: StoreDomainView) =>
  !!d.email && ["not_started", "pending", "failed"].includes(d.email.status);

/** One status per domain, as in the list and on its page. */
export function domainStatus(d: StoreDomainView): {
  label: string;
  tone: "success" | "warning";
  /** Something left to do that doesn't stop the store from working. */
  hint?: string;
} {
  if (d.status === "pending") return { label: "Needs setup", tone: "warning" };
  if (emailWaiting(d)) return { label: "Connected", tone: "success", hint: "Emails need setup" };
  return { label: "Connected", tone: "success" };
}

/** p=MIGfMA0…IDAQAB: long values (DKIM keys) shortened on screen; copying gives all of it. */
export const shorten = (v: string, max = 48) =>
  v.length > max
    ? `${v.slice(0, Math.ceil(max / 2) - 3)}…${v.slice(-(Math.floor(max / 2) - 3))}`
    : v;

export function CopyText({
  text,
  label,
  show,
  wrap,
}: {
  text: string;
  label: string;
  show?: string;
  /** Break long names over lines rather than cutting them off. */
  wrap?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
      <span className={cn("font-mono", wrap ? "break-all" : "truncate")} title={text}>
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

export function RecordStatus({ status }: { status: string | null | undefined }) {
  if (!status) return null;
  if (status === "verified") return <Badge tone="success">Verified</Badge>;
  if (status === "failed") return <Badge tone="danger">Not found</Badge>;
  return <Badge tone="warning">Waiting</Badge>;
}

/** What DNS has for the name now: "(empty)" when nothing, "—" when it wasn't looked up. */
function Current({ r }: { r: DnsRecord }) {
  if (!r.current) return <span className="text-fg-subtle">—</span>;
  if (r.current.length === 0) return <span className="text-fg-subtle">(empty)</span>;
  return (
    <span className="font-mono text-fg-muted" title={r.current.join(", ")}>
      {shorten(r.current.join(", "), 32)}
    </span>
  );
}

/**
 * The records to add or change, as Shopify shows them: Type, Name, Current value → Update to.
 * A table from the sm breakpoint; one compact card per record on phones.
 */
export function RecordsTable({
  records,
  caption,
  mode,
}: {
  records: DnsRecord[];
  caption: string;
  /** "update": Current value → Update to (website) · "add": Value and Status (email). */
  mode: "update" | "add";
}) {
  const mx = records.some((r) => r.priority != null);
  const nameOf = (r: DnsRecord) => r.host || r.name;
  return (
    <>
      <ul className="flex flex-col gap-2 sm:hidden" aria-label={caption}>
        {records.map((r) => (
          <li
            key={`${r.type}-${r.name}-${r.value}`}
            className="min-w-0 rounded-lg border border-border p-3 text-sm"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-mono text-xs font-semibold">{r.type}</span>
              <span className="min-w-0 flex-1">
                <CopyText text={nameOf(r)} label={`name of the ${r.type} record`} wrap />
              </span>
              {mode === "add" && <RecordStatus status={r.status} />}
            </div>
            {mode === "update" && (
              <div className="mt-2 flex min-w-0 gap-2 text-xs">
                <span className="w-24 shrink-0 text-fg-muted">Current value</span>
                <span className="min-w-0 truncate">
                  <Current r={r} />
                </span>
              </div>
            )}
            <div className="mt-1 flex min-w-0 gap-2 text-xs">
              <span className="w-24 shrink-0 text-fg-muted">
                {mode === "update" ? "Update to" : "Value"}
              </span>
              <span className="min-w-0 flex-1">
                <CopyText
                  text={r.value}
                  show={shorten(r.value, 28)}
                  label={`value of the ${r.type} record`}
                />
              </span>
            </div>
            {r.priority != null && (
              <div className="mt-1 flex gap-2 text-xs">
                <span className="w-24 shrink-0 text-fg-muted">Priority</span>
                <span className="font-mono">{r.priority}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="hidden overflow-hidden rounded-lg border border-border sm:block">
        <table className="w-full table-fixed text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-surface-sunken text-left text-xs text-fg-muted">
            <tr>
              <th scope="col" className="w-20 px-3 py-2 font-medium">
                Type
              </th>
              <th scope="col" className="w-56 px-3 py-2 font-medium">
                Name
              </th>
              {mode === "update" && (
                <th scope="col" className="px-3 py-2 font-medium">
                  Current value
                </th>
              )}
              <th
                scope="col"
                className={cn("px-3 py-2 font-medium", mode === "update" && "w-[44%]")}
              >
                {mode === "update" ? "Update to" : "Value"}
              </th>
              {mx && (
                <th scope="col" className="w-20 px-3 py-2 font-medium">
                  Priority
                </th>
              )}
              {mode === "add" && (
                <th scope="col" className="w-28 px-3 py-2 font-medium">
                  Status
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {records.map((r) => (
              <tr key={`${r.type}-${r.name}-${r.value}`}>
                <td className="px-3 py-2.5 font-mono text-xs font-semibold">{r.type}</td>
                <td className="px-3 py-2.5">
                  <CopyText text={nameOf(r)} label={`name of the ${r.type} record`} wrap />
                </td>
                {mode === "update" && (
                  <td className="px-3 py-2.5">
                    <span className="flex min-w-0 items-center justify-between gap-2">
                      <span className="min-w-0 truncate">
                        <Current r={r} />
                      </span>
                      <ArrowRight aria-hidden className="size-4 shrink-0 text-fg-muted" />
                    </span>
                  </td>
                )}
                <td className="px-3 py-2.5 font-medium">
                  <CopyText
                    text={r.value}
                    show={shorten(r.value)}
                    label={`value of the ${r.type} record`}
                  />
                </td>
                {mx && <td className="px-3 py-2.5 font-mono">{r.priority ?? ""}</td>}
                {mode === "add" && (
                  <td className="px-3 py-2.5">
                    <RecordStatus status={r.status} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** A setup step: a dashed circle until done, then a check. */
export function Step({
  done,
  muted,
  title,
  aside,
  children,
}: {
  done: boolean;
  muted?: boolean;
  title: string;
  aside?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className={cn(
          "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
          done ? "bg-success text-white" : "border-2 border-dashed border-fg-subtle",
        )}
      >
        {done && <Check className="size-3.5" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className={cn("font-medium", muted && !done && "text-fg-muted")}>
            {title}
            <span className="sr-only">{done ? " (done)" : " (to do)"}</span>
          </p>
          {aside}
        </div>
        {children && <div className="mt-3">{children}</div>}
      </div>
    </li>
  );
}
