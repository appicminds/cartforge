"use client";

import Link from "next/link";
import { Plus, SquarePlus } from "lucide-react";
import { PERMISSIONS, type AddonGroupView } from "@cartforge/types";
import { formatMoney } from "@cartforge/validation";
import {
  Alert,
  Badge,
  Button,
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
import { useAddons } from "@/lib/addons";
import { useSession } from "@/lib/session";
import { useStoreSettings } from "@/lib/store";

const where = (g: AddonGroupView) => {
  const base =
    g.applies_to === "all"
      ? "All products"
      : g.applies_to === "collections"
        ? `${g.collection_ids.length} collection${g.collection_ids.length === 1 ? "" : "s"}`
        : `${g.product_ids.length} product${g.product_ids.length === 1 ? "" : "s"}`;
  const off = g.excluded_product_ids.length;
  return off ? `${base}, off on ${off}` : base;
};

/** Admin: product add-ons (Products → Add-ons). */
export default function AddonsPage() {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.PRODUCTS_WRITE);
  const currency = useStoreSettings().data?.currency ?? "PKR";
  const list = useAddons();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Add-ons"
        description="Choices shown on product pages: an included default and upgrades that cost more, or another product bought with it."
        primaryAction={
          canEdit ? (
            <Button asChild>
              <Link href="/admin/addons/new">
                <Plus aria-hidden /> Create add-on
              </Link>
            </Button>
          ) : undefined
        }
      />
      <Card>
        {list.isError ? (
          <div className="p-4">
            <Alert tone="danger" title="Couldn't load add-ons">
              {list.error.message}
            </Alert>
          </div>
        ) : !list.data ? (
          <div className="p-4">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : list.data.length === 0 ? (
          <EmptyState
            icon={<SquarePlus />}
            title="No add-ons yet"
            description="For example: Sheila — Standard (included) or Customized (+50)."
          />
        ) : (
          <Table>
            <caption className="sr-only">Add-ons</caption>
            <THead>
              <Tr>
                <Th>Add-on</Th>
                <Th>Options</Th>
                <Th>Shown on</Th>
                <Th>Status</Th>
              </Tr>
            </THead>
            <TBody>
              {list.data.map((g) => (
                <Tr key={g.id}>
                  <Td>
                    <Link
                      href={`/admin/addons/${g.id}`}
                      className="font-medium text-primary underline-offset-2 hover:underline"
                    >
                      {g.name}
                    </Link>
                    {g.heading && <p className="text-xs text-fg-muted">{g.heading}</p>}
                  </Td>
                  <Td className="text-fg-muted">
                    {g.options
                      .map((o) =>
                        o.kind === "product" && o.price_minor === null
                          ? `${o.label} (${o.linked?.price_minor != null ? formatMoney(o.linked.price_minor, currency) : "product"})`
                          : o.price_minor
                            ? `${o.label} (+${formatMoney(o.price_minor, currency)})`
                            : o.label,
                      )
                      .join(" · ")}
                  </Td>
                  <Td className="whitespace-nowrap text-fg-muted">{where(g)}</Td>
                  <Td>
                    <Badge tone={g.active ? "success" : "neutral"}>
                      {g.active ? "Active" : "Off"}
                    </Badge>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
