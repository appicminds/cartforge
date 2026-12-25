"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  Input,
  Pagination,
  Select,
  Skeleton,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@cartforge/ui";
import { ExportButton } from "@/components/csv/export-button";
import { formatDate } from "@/lib/format";
import { useSignupForms, useSubscribers, type SubscriberParams } from "@/lib/popups";
import { useDebounced } from "@/lib/use-debounced";

/** Apps → Popups → Subscribers: everyone who signed up through a form. */
export function Subscribers() {
  const [params, setParams] = useState<SubscriberParams>({ page: 1, page_size: 25 });
  const [q, setQ] = useState("");
  const query = useDebounced(q, 300);
  const list = useSubscribers({ ...params, q: query || undefined });
  const forms = useSignupForms({ page: 1, page_size: 100, status: "all" }).data?.data ?? [];
  const rows = list.data?.data ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-fg">Subscribers</h2>
          <p className="text-sm text-fg-muted">
            Everyone who signed up through a form. They&apos;re also in Customers, with their
            consent.
          </p>
        </div>
        <ExportButton
          path="/popups/subscribers.csv"
          query={{ q: query || undefined, form_id: params.form_id }}
          label="Export CSV"
        />
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-3">
          <Input
            aria-label="Search subscribers"
            placeholder="Search by name or email"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setParams((p) => ({ ...p, page: 1 }));
            }}
            className="w-full sm:w-72"
          />
          <Select
            aria-label="Form"
            value={params.form_id ?? ""}
            onChange={(e) =>
              setParams((p) => ({ ...p, page: 1, form_id: e.target.value || undefined }))
            }
            className="w-full sm:w-56"
          >
            <option value="">All forms</option>
            {forms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        </div>
        {list.isPending ? (
          <div className="p-4">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : list.isError ? (
          <div className="p-4">
            <Alert tone="danger" title="Couldn't load subscribers">
              {list.error.message}
            </Alert>
          </div>
        ) : !rows.length ? (
          <EmptyState
            title={query || params.form_id ? "No subscribers match" : "No subscribers yet"}
            description={
              query || params.form_id
                ? undefined
                : "Turn on a form and new subscribers show up here."
            }
          />
        ) : (
          <Table>
            <THead>
              <Tr>
                <Th>Subscriber</Th>
                <Th className="hidden md:table-cell">Form</Th>
                <Th className="hidden sm:table-cell">Code</Th>
                <Th>Email marketing</Th>
                <Th className="hidden lg:table-cell">Signed up</Th>
              </Tr>
            </THead>
            <TBody>
              {rows.map((s) => (
                <Tr key={s.id}>
                  <Td>
                    {s.customer_id ? (
                      <Link
                        href={`/admin/customers/${s.customer_id}`}
                        className="font-medium text-fg hover:underline"
                      >
                        {s.name || s.email}
                      </Link>
                    ) : (
                      <span className="font-medium text-fg">{s.name || s.email}</span>
                    )}
                    {s.name && <span className="block text-xs text-fg-muted">{s.email}</span>}
                  </Td>
                  <Td className="hidden text-fg-muted md:table-cell">
                    {s.form_name ?? "Deleted form"}
                  </Td>
                  <Td className="hidden sm:table-cell">
                    {s.code ? (
                      <span className="flex items-center gap-2">
                        <code className="text-xs">{s.code}</code>
                        {s.code_order_id && <Badge tone="success">Used</Badge>}
                      </span>
                    ) : (
                      <span className="text-fg-muted">–</span>
                    )}
                  </Td>
                  <Td>
                    {s.accepts_marketing ? (
                      <Badge tone="success">Subscribed</Badge>
                    ) : s.confirmed_at === null && !s.customer_id ? (
                      <Badge tone="warning">Waiting to confirm</Badge>
                    ) : (
                      <Badge>Unsubscribed</Badge>
                    )}
                  </Td>
                  <Td className="hidden text-fg-muted lg:table-cell">{formatDate(s.created_at)}</Td>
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
    </div>
  );
}
