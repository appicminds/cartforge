"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Tags } from "lucide-react";
import { PERMISSIONS, type LabelView } from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  IconButton,
  PageHeader,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { LabelChip, LabelDialog, labelWhere } from "@/components/products/label-dialog";
import { useLabelAction, useLabels } from "@/lib/labels";
import { useSession } from "@/lib/session";

/** Admin: Products → Labels. */
export default function LabelsPage() {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.PRODUCTS_WRITE);
  const list = useLabels();
  const action = useLabelAction();
  const toast = useToast();
  const [editing, setEditing] = useState<LabelView | "new" | null>(null);

  const move = (i: number, by: -1 | 1) => {
    const ids = list.data!.map((l) => l.id);
    const [id] = ids.splice(i, 1);
    ids.splice(i + by, 0, id!);
    action.mutate({ kind: "order", ids }, { onError: (e) => toast.error(e.message) });
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Labels"
        description="Short tags on product photos, like “Exclusive” or “New to sale”. A product shows up to two: the ones picked on it first, then collection rules and automatic labels in the order below."
        primaryAction={
          canEdit ? (
            <Button onClick={() => setEditing("new")}>
              <Plus aria-hidden /> Add label
            </Button>
          ) : undefined
        }
      />
      <Card>
        {list.isError ? (
          <div className="p-4">
            <Alert tone="danger" title="Couldn't load labels">
              {list.error.message}
            </Alert>
          </div>
        ) : !list.data ? (
          <div className="p-4">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : list.data.length === 0 ? (
          <EmptyState icon={<Tags />} title="No labels yet" description="Add one to get started." />
        ) : (
          <ol className="divide-y divide-border" aria-label="Labels, strongest first">
            {list.data.map((l, i) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="w-6 text-right text-xs tabular-nums text-fg-subtle">{i + 1}</span>
                <div className="min-w-40">
                  <LabelChip name={l.name} style={l.style} bg={l.bg_color} fg={l.text_color} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    {l.kind === "auto" ? (
                      <Badge tone="info" className="mr-2">
                        Automatic
                      </Badge>
                    ) : null}
                    <span className="text-fg-muted">{labelWhere(l)}</span>
                  </p>
                </div>
                <Badge tone={l.enabled ? "success" : "neutral"}>{l.enabled ? "On" : "Off"}</Badge>
                {canEdit && (
                  <div className="flex items-center gap-1">
                    <IconButton
                      label={`Move ${l.name} up`}
                      icon={<ArrowUp />}
                      disabled={i === 0 || action.isPending}
                      onClick={() => move(i, -1)}
                    />
                    <IconButton
                      label={`Move ${l.name} down`}
                      icon={<ArrowDown />}
                      disabled={i === list.data.length - 1 || action.isPending}
                      onClick={() => move(i, 1)}
                    />
                    <Button size="sm" variant="secondary" onClick={() => setEditing(l)}>
                      Edit
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </Card>
      <Card>
        <CardHeader
          className="pb-4"
          title="How they look"
          description="The label's style is set here. Where labels sit on the photo, and their shape, are theme settings: Online store → Customize → Theme settings → Product cards."
        />
      </Card>
      {editing && (
        <LabelDialog label={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
