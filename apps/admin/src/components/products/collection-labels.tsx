"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus } from "lucide-react";
import { MAX_PRODUCT_LABELS } from "@cartforge/types";
import { LabelChip, LabelDialog } from "@/components/products/label-dialog";
import { MultiSelect } from "@/components/multi-select";
import { useCollectionLabels, useLabels, useSetCollectionLabels } from "@/lib/labels";

/**
 * The collection page's labels, held as a draft so they save with the collection's main
 * Save (and Discard) instead of having their own button. Same flow as the product page.
 */
export function useCollectionLabelsDraft(collectionId: string) {
  const q = useCollectionLabels(collectionId);
  const set = useSetCollectionLabels(collectionId);
  const [draft, setDraft] = useState<string[] | null>(null);
  const saved = q.data?.label_ids ?? null;
  const value = draft ?? saved;
  const dirty = !!draft && !!saved && [...draft].sort().join() !== [...saved].sort().join();
  return {
    value,
    dirty,
    saving: set.isPending,
    onChange: setDraft,
    /** A label made from this page is already saved with this collection: just show it. */
    added: (id: string) => setDraft((d) => (d && !d.includes(id) ? [...d, id] : d)),
    reset: () => setDraft(null),
    save: async () => {
      if (!dirty || !draft) return;
      await set.mutateAsync(draft);
      setDraft(null);
    },
  };
}

/** Labels field on the collection page: search to pick, with a preview under it. */
export function CollectionLabelsField({
  collectionId,
  draft,
  disabled,
}: {
  collectionId: string;
  draft: ReturnType<typeof useCollectionLabelsDraft>;
  disabled?: boolean;
}) {
  const labels = useLabels();
  const [creating, setCreating] = useState(false);
  const { value, onChange } = draft;
  if (!value || !labels.data) return null;
  const byId = new Map(labels.data.map((l) => [l.id, l]));

  return (
    <div className="flex flex-col gap-2" data-testid="collection-labels">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm text-fg">Labels</span>
        <span className="flex items-baseline gap-3">
          {!disabled && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="inline-flex items-center gap-0.5 text-xs text-primary underline-offset-2 hover:underline"
            >
              <Plus aria-hidden className="size-3" /> New
            </button>
          )}
          <Link
            href="/admin/labels"
            className="text-xs text-primary underline-offset-2 hover:underline"
          >
            Manage
          </Link>
        </span>
      </div>
      <MultiSelect
        label="Labels"
        testId="collection-labels-select"
        options={labels.data.map((l) => ({
          id: l.id,
          label: l.name,
          hint: l.enabled ? undefined : "Off",
        }))}
        value={value}
        onChange={onChange}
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
        Shown on every product in this collection, after the labels picked on each product. A
        product shows up to {MAX_PRODUCT_LABELS}.
      </span>
      {creating && (
        <LabelDialog
          label={null}
          collectionId={collectionId}
          onClose={() => setCreating(false)}
          onSaved={(l) => {
            if (l.collection_ids.includes(collectionId)) draft.added(l.id);
          }}
        />
      )}
    </div>
  );
}
