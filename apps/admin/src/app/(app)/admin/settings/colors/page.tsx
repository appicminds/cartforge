"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Plus } from "lucide-react";
import { PERMISSIONS, type StoreColorView } from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Input,
  Menu,
  PageHeader,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { Swatch } from "@/components/tag-input";
import { ColorDialog } from "@/components/products/variants/color-dialog";
import { ApiError } from "@/lib/api-client";
import { useSaveStoreColor, useStoreColors } from "@/lib/colors";
import { storeKey, useSession } from "@/lib/session";

/**
 * The store's colours (Shopify's colour entries): every product's colour option offers
 * them, and changing one here changes it on every product that uses it.
 */
export default function ColorsPage() {
  const { can, store } = useSession();
  const canEdit = can(PERMISSIONS.PRODUCTS_WRITE);
  const colors = useStoreColors();
  const save = useSaveStoreColor();
  const toast = useToast();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<StoreColorView | "new" | null>(null);
  const [removing, setRemoving] = useState<StoreColorView | null>(null);
  const [q, setQ] = useState("");

  const shown = (colors.data ?? []).filter(
    (c) =>
      !q.trim() ||
      c.name.toLowerCase().includes(q.trim().toLowerCase()) ||
      c.base_colors.some((b) => b.toLowerCase() === q.trim().toLowerCase()),
  );
  const current = editing && editing !== "new" ? editing : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Colors"
        description="Your store's colors, offered on every product's color option. Change one here and every product that uses it follows."
        primaryAction={
          canEdit && (
            <Button onClick={() => setEditing("new")}>
              <Plus aria-hidden /> Add color
            </Button>
          )
        }
      />
      {!canEdit && (
        <Alert tone="info" title="View only">
          Your role can see colors but not change them.
        </Alert>
      )}

      <Card>
        <CardHeader
          title="Your colors"
          description={
            colors.data
              ? `${colors.data.length} color${colors.data.length === 1 ? "" : "s"}. Standard colors like Black and Navy are always offered too.`
              : undefined
          }
        />
        <CardBody className="flex flex-col gap-4">
          {(colors.data?.length ?? 0) > 8 && (
            <Input
              type="search"
              aria-label="Search colors"
              placeholder="Search by name or base color"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          )}
          {colors.isError ? (
            <Alert tone="danger" title="Couldn't load colors">
              {colors.error.message}
            </Alert>
          ) : !colors.data ? (
            <Skeleton className="h-24 w-full" />
          ) : !colors.data.length ? (
            <p className="text-sm text-fg-muted">
              No colors of your own yet. Add one here, or with “Add new color” on a product&apos;s
              color option.
            </p>
          ) : !shown.length ? (
            <p className="text-sm text-fg-muted">No colors match “{q.trim()}”.</p>
          ) : (
            <ul className="divide-y divide-border" aria-label="Colors">
              {shown.map((c) => (
                <li
                  key={c.id}
                  aria-label={c.name}
                  className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center">
                    <Swatch color={c.hex} className="size-6" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{c.name}</span>
                      <span className="font-mono text-xs text-fg-subtle">{c.hex}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {c.base_colors.map((b) => (
                        <Badge key={b}>{b}</Badge>
                      ))}
                      <span className="text-xs text-fg-muted">
                        {c.products
                          ? `Used on ${c.products} product${c.products === 1 ? "" : "s"}`
                          : "Not used yet"}
                      </span>
                    </div>
                  </div>
                  {canEdit && (
                    <Menu
                      label={`Actions for ${c.name}`}
                      trigger={<MoreHorizontal aria-hidden className="size-4" />}
                      items={[
                        { label: "Edit", onSelect: () => setEditing(c) },
                        { label: "Delete", destructive: true, onSelect: () => setRemoving(c) },
                      ]}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <ColorDialog
        open={editing !== null}
        editing={!!current}
        renaming
        initial={{
          name: current?.name ?? "",
          hex: current?.hex,
          base_colors: current?.base_colors,
        }}
        onClose={() => setEditing(null)}
        onSave={async (entry) => {
          try {
            if (current)
              await save.mutateAsync({
                kind: "update",
                id: current.id,
                body: {
                  ...(entry.name !== current.name ? { name: entry.name } : {}),
                  hex: entry.hex,
                  base_colors: entry.base_colors,
                },
              });
            else await save.mutateAsync({ kind: "create", body: entry });
          } catch (e) {
            return e instanceof ApiError ? e.message : "Couldn't save the color. Try again.";
          }
          // Products show the new name and swatch next time they're opened.
          if (current)
            void qc.invalidateQueries({ queryKey: storeKey(store?.store_id, "products") });
          toast.success(current ? "Color saved" : "Color added");
          setEditing(null);
        }}
      />

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={`Delete ${removing?.name ?? "color"}?`}
        description="It won't be offered on products any more. Products that use it keep the value and its swatch."
        confirmLabel="Delete color"
        destructive
        onConfirm={() => {
          const c = removing;
          setRemoving(null);
          if (c)
            save.mutate(
              { kind: "remove", id: c.id },
              {
                onSuccess: () => toast.success(`${c.name} deleted`),
                onError: (err) => toast.error(err.message),
              },
            );
        }}
      />
    </div>
  );
}
