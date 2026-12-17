"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MAX_PRODUCT_LABELS, PERMISSIONS, type LabelView } from "@cartforge/types";
import { Button, Card, CardBody, CardHeader, Dialog, Select, useToast } from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import {
  LABEL_STYLE_CLASS,
  useBulkLabel,
  useLabels,
  useProductLabels,
  useSetProductLabels,
} from "@/lib/labels";
import { useSession } from "@/lib/session";

export function LabelChip({ name, style }: { name: string; style: LabelView["style"] }) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-[0.65rem] font-medium uppercase tracking-[0.14em] ${LABEL_STYLE_CLASS[style]}`}
    >
      {name}
    </span>
  );
}

/** Product page: up to two labels picked on this product, and what shoppers see. */
export function ProductLabelsCard({ productId }: { productId: string }) {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.PRODUCTS_WRITE);
  const labels = useLabels();
  const q = useProductLabels(productId);
  const set = useSetProductLabels(productId);
  const toast = useToast();
  const [picked, setPicked] = useState<string[]>([]);
  const [hideAuto, setHideAuto] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    setPicked(q.data.label_ids);
    setHideAuto(q.data.hide_auto_labels);
  }, [q.data]);

  if (!q.data || !labels.data) return null;
  // Automatic labels aren't picked by hand; they follow their rule.
  const choices = labels.data.filter((l) => l.kind === "manual");
  const dirty = picked.join() !== q.data.label_ids.join() || hideAuto !== q.data.hide_auto_labels;
  const slots = Array.from({ length: MAX_PRODUCT_LABELS }, (_, i) => picked[i] ?? "");

  const save = () =>
    set.mutate(
      { label_ids: picked.filter(Boolean), hide_auto_labels: hideAuto },
      {
        onSuccess: () => toast.success("Labels saved"),
        onError: (e) => toast.error(e.message),
      },
    );

  return (
    <Card className="mt-6">
      <CardHeader
        title="Labels"
        description="Tags on the product photo, like “Exclusive”. Up to two show."
        actions={
          <Link
            href="/admin/labels"
            className="text-sm text-primary underline-offset-2 hover:underline"
          >
            Manage labels
          </Link>
        }
      />
      <CardBody className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {slots.map((value, i) => (
            <label key={i} className="flex flex-col gap-1 text-sm">
              {i === 0 ? "First label" : "Second label"}
              <Select
                value={value}
                disabled={!canEdit || (i === 1 && !picked[0])}
                data-testid={`product-label-${i}`}
                onChange={(e) => {
                  const next = [...slots];
                  next[i] = e.target.value;
                  setPicked(next.filter(Boolean).filter((v, j, a) => a.indexOf(v) === j));
                }}
              >
                <option value="">None</option>
                {choices.map((l) => (
                  <option key={l.id} value={l.id} disabled={slots.includes(l.id) && value !== l.id}>
                    {l.name}
                    {l.enabled ? "" : " (off)"}
                  </option>
                ))}
              </Select>
            </label>
          ))}
        </div>
        <Toggle
          label="Hide automatic and collection labels on this product"
          description="Only the labels picked above show."
          checked={hideAuto}
          disabled={!canEdit}
          onChange={setHideAuto}
        />
        <div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
          Shoppers see:{" "}
          {q.data.showing.length ? (
            q.data.showing.map((l) => <LabelChip key={l.key} name={l.text} style={l.style} />)
          ) : (
            <span>no labels</span>
          )}
        </div>
        {canEdit && (
          <div>
            <Button onClick={save} disabled={!dirty} loading={set.isPending}>
              Save labels
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/** Product list bulk action: add a label to, or remove it from, the selected products. */
export function BulkLabelDialog({
  action,
  productIds,
  onClose,
  onDone,
}: {
  action: "add" | "remove" | null;
  productIds: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const labels = useLabels();
  const bulk = useBulkLabel();
  const toast = useToast();
  const [labelId, setLabelId] = useState("");
  useEffect(() => setLabelId(""), [action]);
  if (!action) return null;
  const choices = (labels.data ?? []).filter((l) => l.kind === "manual");
  const apply = () =>
    bulk.mutate(
      { label_id: labelId, action, product_ids: productIds },
      {
        onSuccess: (r) => {
          const n = (k: number) => `${k} product${k === 1 ? "" : "s"}`;
          toast.success(
            r.skipped
              ? `Updated ${n(r.updated)}; ${n(r.skipped)} already show two labels`
              : `Updated ${n(r.updated)}`,
          );
          onDone();
        },
        onError: (e) => toast.error(e.message),
      },
    );
  return (
    <Dialog
      open
      onClose={() => !bulk.isPending && onClose()}
      title={action === "add" ? "Add label" : "Remove label"}
      description={
        action === "add"
          ? "Products that already show two labels are left as they are."
          : "Only labels picked on the products are removed; collection and automatic labels stay."
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={bulk.isPending}>
            Cancel
          </Button>
          <Button onClick={apply} disabled={!labelId} loading={bulk.isPending}>
            {action === "add" ? "Add label" : "Remove label"}
          </Button>
        </>
      }
    >
      <label className="flex flex-col gap-1 text-sm">
        Label
        <Select value={labelId} onChange={(e) => setLabelId(e.target.value)}>
          <option value="">Choose a label</option>
          {choices.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
      </label>
    </Dialog>
  );
}
