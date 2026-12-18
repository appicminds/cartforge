"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { PERMISSIONS } from "@cartforge/types";
import { Button, Card, CardBody, CardHeader, Skeleton, useToast } from "@cartforge/ui";
import { LabelChip, LabelDialog } from "@/components/products/label-dialog";
import { useCollectionLabels, useLabels, useSetCollectionLabels } from "@/lib/labels";
import { useSession } from "@/lib/session";

/**
 * Collection page: the labels every product in this collection shows. Tick existing labels,
 * or create one here (it starts ticked for this collection).
 */
export function CollectionLabelsCard({ collectionId }: { collectionId: string }) {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.PRODUCTS_WRITE);
  const labels = useLabels();
  const q = useCollectionLabels(collectionId);
  const set = useSetCollectionLabels(collectionId);
  const toast = useToast();
  const [picked, setPicked] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (q.data) setPicked(q.data.label_ids);
  }, [q.data]);

  const saved = q.data?.label_ids ?? [];
  const dirty = [...picked].sort().join() !== [...saved].sort().join();
  const save = () =>
    set.mutate(picked, {
      onSuccess: () => toast.success("Collection labels saved"),
      onError: (e) => toast.error(e.message),
    });

  return (
    <Card data-testid="collection-labels">
      <CardHeader
        title="Labels"
        description="Shown on every product in this collection, after the labels picked on each product."
        actions={
          <Link
            href="/admin/labels"
            className="text-sm text-primary underline-offset-2 hover:underline"
          >
            Manage labels
          </Link>
        }
      />
      <CardBody className="flex flex-col gap-3">
        {!labels.data || !q.data ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <>
            {labels.data.length === 0 ? (
              <p className="text-sm text-fg-muted">No labels yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {labels.data.map((l) => (
                  <li key={l.id}>
                    <label className="flex items-center gap-3 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-[var(--cf-color-primary)]"
                        disabled={!canEdit}
                        checked={picked.includes(l.id)}
                        onChange={(e) =>
                          setPicked((p) =>
                            e.target.checked ? [...p, l.id] : p.filter((x) => x !== l.id),
                          )
                        }
                      />
                      <LabelChip name={l.name} style={l.style} bg={l.bg_color} fg={l.text_color} />
                      {!l.enabled && <span className="text-xs text-fg-muted">Off</span>}
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button onClick={save} disabled={!dirty} loading={set.isPending}>
                  Save labels
                </Button>
                <Button variant="secondary" onClick={() => setCreating(true)}>
                  <Plus aria-hidden /> New label
                </Button>
              </div>
            )}
          </>
        )}
      </CardBody>
      {creating && (
        <LabelDialog
          label={null}
          collectionId={collectionId}
          onClose={() => setCreating(false)}
          onSaved={(l) =>
            // Saved with this collection ticked: show it ticked without touching other edits.
            setPicked((p) => (l.collection_ids.includes(collectionId) ? [...p, l.id] : p))
          }
        />
      )}
    </Card>
  );
}
