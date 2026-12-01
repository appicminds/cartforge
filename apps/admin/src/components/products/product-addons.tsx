"use client";

import Link from "next/link";
import { PERMISSIONS } from "@cartforge/types";
import { formatMoney } from "@cartforge/validation";
import { Card, CardBody, CardHeader, useToast } from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { useProductAddons, useSetProductAddon } from "@/lib/addons";
import { useSession } from "@/lib/session";
import { useStoreSettings } from "@/lib/store";

const VIA = { all: "On all products", collections: "Through a collection", products: "Added here" };

/** Product page: which add-ons (e.g. Sheila) show on this product, switchable one by one. */
export function ProductAddonsCard({ productId }: { productId: string }) {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.PRODUCTS_WRITE);
  const currency = useStoreSettings().data?.currency ?? "PKR";
  const q = useProductAddons(productId);
  const set = useSetProductAddon(productId);
  const toast = useToast();
  if (!q.data) return null;

  return (
    <Card className="mt-6">
      <CardHeader
        title="Add-ons"
        description="Choices shoppers make on this product's page."
        actions={
          <Link
            href="/admin/addons"
            className="text-sm text-primary underline-offset-2 hover:underline"
          >
            Manage add-ons
          </Link>
        }
      />
      <CardBody className="flex flex-col gap-4">
        {q.data.length === 0 ? (
          <p className="text-sm text-fg-muted">
            No add-ons yet.{" "}
            <Link
              href="/admin/addons/new"
              className="text-primary underline-offset-2 hover:underline"
            >
              Create one
            </Link>{" "}
            , for example a sheila that's included, with an upgrade that costs more.
          </p>
        ) : (
          q.data.map(({ group, enabled, via }) => (
            <Toggle
              key={group.id}
              label={group.active ? group.name : `${group.name} (off everywhere)`}
              description={[
                group.options
                  .map((o) =>
                    o.price_minor ? `${o.label} +${formatMoney(o.price_minor, currency)}` : o.label,
                  )
                  .join(" · "),
                enabled && via ? VIA[via] : null,
              ]
                .filter(Boolean)
                .join(" — ")}
              checked={enabled}
              disabled={!canEdit || set.isPending}
              onChange={(on) =>
                set.mutate(
                  { group_id: group.id, enabled: on },
                  {
                    onSuccess: () =>
                      toast.success(on ? `${group.name} shown` : `${group.name} hidden`),
                    onError: (err) => toast.error(err.message),
                  },
                )
              }
            />
          ))
        )}
      </CardBody>
    </Card>
  );
}
