"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MAX_PRODUCT_LABELS } from "@cartforge/types";
import { Button, Dialog, Select, useToast } from "@cartforge/ui";
import { LabelChip } from "@/components/products/label-dialog";
import { MultiSelect } from "@/components/multi-select";
import { Toggle } from "@/components/toggle";
import { useBulkLabel, useLabels, useProductLabels, useSetProductLabels } from "@/lib/labels";

export { LabelChip };

export interface LabelsDraft {
  label_ids: string[];
  hide_auto_labels: boolean;
}

/**
 * The product page's label picks, held as a draft so they save with the product form's
 * main Save (and count as unsaved changes) instead of having their own button.
 */
export function useProductLabelsDraft(productId: string | undefined) {
  const q = useProductLabels(productId);
  const set = useSetProductLabels(productId);
  const [draft, setDraft] = useState<LabelsDraft | null>(null);
  const saved: LabelsDraft | null = q.data
    ? { label_ids: q.data.label_ids, hide_auto_labels: q.data.hide_auto_labels }
    : null;
  const value = draft ?? saved;
  const dirty =
    !!draft &&
    !!saved &&
    (draft.label_ids.join() !== saved.label_ids.join() ||
      draft.hide_auto_labels !== saved.hide_auto_labels);
  return {
    value,
    showing: q.data?.showing ?? [],
    savedIds: saved?.label_ids ?? [],
    dirty,
    onChange: setDraft,
    reset: () => setDraft(null),
    save: async () => {
      if (!dirty || !draft) return;
      await set.mutateAsync(draft);
      setDraft(null);
    },
  };
}

/** Labels field for the product form's Organization box, under Tags. */
export function ProductLabelsField({
  draft,
  disabled,
}: {
  draft: ReturnType<typeof useProductLabelsDraft>;
  disabled?: boolean;
}) {
  const labels = useLabels();
  const { value, showing, onChange } = draft;
  if (!value || !labels.data) return null;
  // Automatic labels aren't picked by hand; they follow their rule.
  const choices = labels.data.filter((l) => l.kind === "manual");
  const byId = new Map(choices.map((l) => [l.id, l]));
  // Live preview: the picks first (in order, when on), then, unless hidden, whatever else
  // the product shows now (collection and automatic labels), up to the limit.
  const picked = value.label_ids.flatMap((id) => {
    const l = byId.get(id);
    return l && l.enabled
      ? [{ key: l.key, text: l.name, style: l.style, bg: l.bg_color, fg: l.text_color }]
      : [];
  });
  const savedPicks = new Set(
    labels.data.filter((l) => draft.savedIds.includes(l.id)).map((l) => l.key),
  );
  const others = value.hide_auto_labels
    ? []
    : showing.filter((l) => !savedPicks.has(l.key) && !picked.some((p) => p.key === l.key));
  const preview = [...picked, ...others].slice(0, MAX_PRODUCT_LABELS);

  return (
    <div className="flex flex-col gap-2" data-testid="product-labels">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm text-fg">Labels</span>
        <Link
          href="/admin/labels"
          className="text-xs text-primary underline-offset-2 hover:underline"
        >
          Manage
        </Link>
      </div>
      <MultiSelect
        label="Labels"
        testId="product-labels-select"
        options={choices.map((l) => ({
          id: l.id,
          label: l.name,
          hint: l.enabled ? undefined : "Off",
        }))}
        value={value.label_ids}
        onChange={(ids) => onChange({ ...value, label_ids: ids })}
        max={MAX_PRODUCT_LABELS}
        disabled={disabled}
        placeholder="Search labels…"
        emptyText="No labels match."
        renderChip={(o) => {
          const l = byId.get(o.id);
          return l ? (
            <LabelChip name={l.name} style={l.style} bg={l.bg_color} fg={l.text_color} />
          ) : (
            o.label
          );
        }}
      />
      <span className="text-xs text-fg-subtle">
        Tags on the product photo. Up to {MAX_PRODUCT_LABELS}; the first picked shows first.
      </span>
      <Toggle
        label="Only show these labels"
        description="Hides automatic and collection labels on this product."
        checked={value.hide_auto_labels}
        disabled={disabled}
        onChange={(v) => onChange({ ...value, hide_auto_labels: v })}
      />
      <div
        className="flex flex-col gap-1.5 rounded-lg border border-border p-3"
        data-testid="product-labels-preview"
      >
        <span className="text-xs text-fg-muted">
          {draft.dirty ? "Shoppers will see (not saved yet)" : "Shoppers see"}
        </span>
        {preview.length ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {preview.map((l) => (
              <LabelChip key={l.key} name={l.text} style={l.style} bg={l.bg} fg={l.fg} />
            ))}
          </div>
        ) : (
          <span className="text-xs text-fg-subtle">No labels</span>
        )}
      </div>
    </div>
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
