"use client";

import Link from "next/link";
import { BellRing } from "lucide-react";
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tr,
} from "@cartforge/ui";
import { formatDateTime } from "@/lib/format";
import { useStockAlerts } from "@/lib/inventory";

/** Shoppers waiting for sold-out items; each is emailed once when stock comes back. */
export default function BackInStockPage() {
  const alerts = useStockAlerts();
  const rows = alerts.data?.data ?? [];
  const waiting = rows.filter((r) => !r.notified_at).length;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Back in stock requests"
        description="Shoppers who asked to hear when a sold-out item is available. They're emailed automatically when you add stock."
      />
      {alerts.isError && <Alert tone="danger">Couldn&apos;t load the requests. Try again.</Alert>}
      <Card>
        {alerts.isLoading ? (
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-6" />
            <Skeleton className="h-6" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<BellRing className="size-6" aria-hidden />}
            title="No requests yet"
            description="Add the “Stock and back-in-stock” block to your product page so shoppers can ask to be told when a size is back."
          />
        ) : (
          <>
            <p className="border-b border-border px-4 py-3 text-sm text-fg-muted">
              {waiting} waiting · {rows.length - waiting} emailed
            </p>
            <Table>
              <THead>
                <Tr>
                  <Th>Item</Th>
                  <Th>Email</Th>
                  <Th>Asked</Th>
                  <Th>Status</Th>
                </Tr>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <Tr key={r.id}>
                    <Td>
                      <Link
                        href={`/admin/products/${r.product_id}`}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {r.product_title}
                      </Link>
                      {r.variant_title && r.variant_title !== "Default" && (
                        <span className="block text-xs text-fg-muted">{r.variant_title}</span>
                      )}
                    </Td>
                    <Td>{r.email}</Td>
                    <Td className="whitespace-nowrap">{formatDateTime(r.created_at)}</Td>
                    <Td>
                      {r.notified_at ? (
                        <Badge tone="success">Emailed {formatDateTime(r.notified_at)}</Badge>
                      ) : (
                        <Badge tone="warning">Waiting</Badge>
                      )}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </>
        )}
      </Card>
    </div>
  );
}
