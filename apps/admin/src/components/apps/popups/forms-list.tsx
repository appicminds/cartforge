"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Copy, MoreHorizontal, Pencil, Plus, Power, Trash2 } from "lucide-react";
import {
  PERMISSIONS,
  POPUPS_ERROR_CODES,
  SIGNUP_FORM_TYPE_LABELS,
  type SignupFormListItem,
} from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Menu,
  Pagination,
  Skeleton,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { useDebounced } from "@/lib/use-debounced";
import { useFormAction, useSignupForms, type FormListParams } from "@/lib/popups";
import { useSession } from "@/lib/session";
import { LayoutThumb } from "@shopsyard-app/popups/admin";

const BASE = "/admin/apps/popups/forms";
const STATUS_TABS = [
  ["all", "All"],
  ["on", "On"],
  ["off", "Off"],
  ["draft", "Drafts"],
] as const;

const offerText = (f: SignupFormListItem) =>
  f.offer.type === "percent"
    ? `${f.offer.value}% off`
    : f.offer.type === "fixed"
      ? "Amount off"
      : f.offer.type === "free_shipping"
        ? "Free shipping"
        : "No code";

const num = new Intl.NumberFormat("en");

/** Apps → Popups → Forms: every form with its last 30 days, turn on or off, edit, copy. */
export function FormsList() {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.POPUPS_MANAGE);
  const [params, setParams] = useState<FormListParams>({
    page: 1,
    page_size: 25,
    status: "all",
  });
  const [q, setQ] = useState("");
  const query = useDebounced(q, 300);
  const list = useSignupForms({ ...params, q: query || undefined });
  const action = useFormAction();
  const toast = useToast();
  const router = useRouter();
  const [remove, setRemove] = useState<SignupFormListItem | null>(null);
  const [limit, setLimit] = useState<string | null>(null);

  const toggle = (f: SignupFormListItem) =>
    action.mutate(
      { kind: "status", id: f.id, status: f.status === "on" ? "off" : "on" },
      {
        onSuccess: (v) =>
          toast.success(v?.status === "on" ? `${f.name} is on` : `${f.name} is off`),
        onError: (e) =>
          e instanceof ApiError && e.code === POPUPS_ERROR_CODES.FORMS_ON_LIMIT
            ? setLimit(e.message)
            : toast.error(e.message),
      },
    );

  const rows = list.data?.data ?? [];
  const empty = !list.isPending && !rows.length && params.status === "all" && !query;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-fg">Forms</h2>
          <p className="text-sm text-fg-muted">
            Popups, slide-ins, bars and footer forms. Each one takes your theme&apos;s look.
          </p>
        </div>
        {canEdit && (
          <Button asChild>
            <Link href={`${BASE}/new`}>
              <Plus aria-hidden /> Create form
            </Link>
          </Button>
        )}
      </div>

      {limit && (
        <Alert
          tone="warning"
          title="You've reached the forms you can have on at once"
          action={
            <Button size="sm" variant="secondary" onClick={() => setLimit(null)}>
              Got it
            </Button>
          }
        >
          {limit}
        </Alert>
      )}

      {empty ? (
        <Card>
          <EmptyState
            title="Start growing your email list"
            description="Pick a template, choose what to give subscribers, and turn it on. It uses your theme's fonts, colours and buttons."
            action={
              canEdit ? (
                <Button asChild>
                  <Link href={`${BASE}/new`}>Create your first form</Link>
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-border p-3">
            <div role="tablist" aria-label="Status" className="flex gap-1">
              {STATUS_TABS.map(([v, label]) => (
                <Button
                  key={v}
                  role="tab"
                  aria-selected={params.status === v}
                  size="sm"
                  variant={params.status === v ? "secondary" : "ghost"}
                  onClick={() => setParams((p) => ({ ...p, status: v, page: 1 }))}
                >
                  {label}
                </Button>
              ))}
            </div>
            <Input
              aria-label="Search forms"
              placeholder="Search by name"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setParams((p) => ({ ...p, page: 1 }));
              }}
              className="ml-auto w-full sm:w-64"
            />
          </div>
          {list.isPending ? (
            <div className="p-4">
              <Skeleton className="h-40 w-full" />
            </div>
          ) : list.isError ? (
            <div className="p-4">
              <Alert tone="danger" title="Couldn't load forms">
                {list.error.message}
              </Alert>
            </div>
          ) : !rows.length ? (
            <p className="p-8 text-center text-sm text-fg-muted">No forms match.</p>
          ) : (
            <Table>
              <THead>
                <Tr>
                  <Th>Form</Th>
                  <Th className="hidden md:table-cell">Offer</Th>
                  <Th className="text-right">Views</Th>
                  <Th className="text-right">Signups</Th>
                  <Th className="hidden text-right sm:table-cell">Rate</Th>
                  <Th>Status</Th>
                  <Th>
                    <span className="sr-only">Actions</span>
                  </Th>
                </Tr>
              </THead>
              <TBody>
                {rows.map((f) => (
                  <Tr key={f.id}>
                    <Td>
                      <Link
                        href={`${BASE}/${f.id}`}
                        className="flex items-center gap-3 hover:underline"
                      >
                        <LayoutThumb layout={f.layout} className="hidden w-16 shrink-0 sm:block" />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-fg">{f.name}</span>
                          <span className="block text-xs text-fg-muted">
                            {SIGNUP_FORM_TYPE_LABELS[f.type]}
                          </span>
                        </span>
                      </Link>
                    </Td>
                    <Td className="hidden text-fg-muted md:table-cell">{offerText(f)}</Td>
                    <Td className="text-right tabular-nums">{num.format(f.views)}</Td>
                    <Td className="text-right tabular-nums">{num.format(f.signups)}</Td>
                    <Td className="hidden text-right tabular-nums sm:table-cell">
                      {f.signup_rate === null ? "–" : `${(f.signup_rate * 100).toFixed(1)}%`}
                    </Td>
                    <Td>
                      {canEdit ? (
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            role="switch"
                            checked={f.status === "on"}
                            disabled={action.isPending}
                            onChange={() => toggle(f)}
                            className="size-4 accent-[var(--cf-color-primary)]"
                            aria-label={`${f.name} on`}
                          />
                          <StatusBadge status={f.status} />
                        </label>
                      ) : (
                        <StatusBadge status={f.status} />
                      )}
                    </Td>
                    <Td className="text-right">
                      {canEdit && (
                        <Menu
                          label={`${f.name} options`}
                          align="end"
                          trigger={<MoreHorizontal aria-hidden className="size-4" />}
                          items={[
                            {
                              label: "Edit",
                              icon: <Pencil aria-hidden />,
                              onSelect: () => router.push(`${BASE}/${f.id}`),
                            },
                            {
                              label: f.status === "on" ? "Turn off" : "Turn on",
                              icon: <Power aria-hidden />,
                              onSelect: () => toggle(f),
                            },
                            {
                              label: "Duplicate",
                              icon: <Copy aria-hidden />,
                              onSelect: () =>
                                action.mutate(
                                  { kind: "duplicate", id: f.id },
                                  {
                                    onSuccess: () => toast.success("Copied as a draft"),
                                    onError: (e) => toast.error(e.message),
                                  },
                                ),
                            },
                            {
                              label: "Delete",
                              icon: <Trash2 aria-hidden />,
                              destructive: true,
                              onSelect: () => setRemove(f),
                            },
                          ]}
                        />
                      )}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
          {list.data && list.data.meta.total > params.page_size && (
            <Pagination
              className="border-t border-border p-3"
              page={params.page}
              pageSize={params.page_size}
              total={list.data.meta.total}
              totalPages={list.data.meta.total_pages}
              onPageChange={(page) => setParams((p) => ({ ...p, page }))}
              onPageSizeChange={(page_size) => setParams((p) => ({ ...p, page_size, page: 1 }))}
            />
          )}
        </Card>
      )}
      <p className="text-xs text-fg-muted">Views, signups and rate are for the last 30 days.</p>

      <ConfirmDialog
        open={Boolean(remove)}
        title={`Delete ${remove?.name ?? "this form"}?`}
        description="It stops showing on your store. Its subscribers stay on your list, with their codes."
        confirmLabel="Delete"
        destructive
        pending={action.isPending}
        onClose={() => setRemove(null)}
        onConfirm={() =>
          remove &&
          action.mutate(
            { kind: "delete", id: remove.id },
            {
              onSuccess: () => {
                setRemove(null);
                toast.success("Form deleted");
              },
              onError: (e) => toast.error(e.message),
            },
          )
        }
      />
    </div>
  );
}

export function StatusBadge({ status }: { status: SignupFormListItem["status"] }) {
  return status === "on" ? (
    <Badge tone="success">On</Badge>
  ) : status === "off" ? (
    <Badge>Off</Badge>
  ) : (
    <Badge tone="info">Draft</Badge>
  );
}
