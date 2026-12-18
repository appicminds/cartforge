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
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  PageHeader,
  Select,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { useCollections } from "@/lib/catalog";
import { LabelChip } from "@/components/products/product-labels";
import { AUTO_RULES, useLabelAction, useLabels } from "@/lib/labels";
import { useSession } from "@/lib/session";

const STYLES: { v: LabelView["style"]; l: string }[] = [
  { v: "neutral", l: "Neutral (light grey)" },
  { v: "tint", l: "Soft tint (sale color)" },
  { v: "dark", l: "Dark" },
];

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function where(l: LabelView): string {
  if (l.kind === "auto")
    return (AUTO_RULES[l.key] ?? "Automatic").replace("{days}", String(l.days ?? ""));
  const parts = [
    l.product_count ? `Picked on ${plural(l.product_count, "product")}` : "",
    l.collection_ids.length
      ? `every product in ${plural(l.collection_ids.length, "collection")}`
      : "",
  ].filter(Boolean);
  return parts.length ? parts.join(", and ") : "Not used yet: pick it on products or collections";
}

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
                  <LabelChip name={l.name} style={l.style} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    {l.kind === "auto" ? (
                      <Badge tone="info" className="mr-2">
                        Automatic
                      </Badge>
                    ) : null}
                    <span className="text-fg-muted">{where(l)}</span>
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

function LabelDialog({ label, onClose }: { label: LabelView | null; onClose: () => void }) {
  const action = useLabelAction();
  const toast = useToast();
  const collections = useCollections({ page_size: 100 });
  const [name, setName] = useState(label?.name ?? "");
  const [style, setStyle] = useState<LabelView["style"]>(label?.style ?? "neutral");
  const [enabled, setEnabled] = useState(label?.enabled ?? true);
  const [days, setDays] = useState(String(label?.days ?? ""));
  const [picked, setPicked] = useState<string[]>(label?.collection_ids ?? []);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const auto = label?.kind === "auto";

  const save = () => {
    const n = name.trim();
    if (!n) return setError("Enter a name");
    const d = Number(days);
    if (auto && label.days !== null && (!Number.isInteger(d) || d < 1 || d > 365))
      return setError("Days must be a whole number from 1 to 365");
    action.mutate(
      {
        kind: "save",
        id: label?.id,
        body: {
          name: n,
          style,
          enabled,
          days: auto && label.days !== null ? d : null,
          collection_ids: picked,
          translations: label?.translations ?? {},
        },
      },
      {
        onSuccess: () => {
          toast.success(label ? "Label saved" : "Label added");
          onClose();
        },
        onError: (e) => setError(e.message),
      },
    );
  };

  return (
    <>
      <Dialog
        open
        onClose={onClose}
        title={label ? `Edit “${label.name}”` : "Add label"}
        description={
          auto
            ? `Automatic: ${where(label).toLowerCase()}.`
            : "Pick it on a product's page, in the product list's bulk actions, or show it on every product in a collection."
        }
        footer={
          <div className="flex w-full items-center gap-2">
            {label && !auto && (
              <Button variant="ghost" className="text-danger" onClick={() => setConfirm(true)}>
                Delete
              </Button>
            )}
            <span className="flex-1" />
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save} loading={action.isPending}>
              Save
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label="Text" hint="Short is best: one to three words.">
            {(f) => (
              <Input
                id={f.id}
                aria-describedby={f.describedBy}
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label="Style">
            {(f) => (
              <Select
                id={f.id}
                value={style}
                onChange={(e) => setStyle(e.target.value as LabelView["style"])}
              >
                {STYLES.map((s) => (
                  <option key={s.v} value={s.v}>
                    {s.l}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="flex items-center gap-2 text-sm text-fg-muted">
            Preview: <LabelChip name={name || "Label"} style={style} />
          </div>
          {auto && label.days !== null && (
            <Field label="Show for (days)">
              {(f) => (
                <Input
                  id={f.id}
                  type="number"
                  min={1}
                  max={365}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  className="w-28"
                />
              )}
            </Field>
          )}
          <Toggle
            label="On"
            description={auto ? "Show this label automatically." : "Off hides it everywhere."}
            checked={enabled}
            onChange={setEnabled}
          />
          <fieldset>
            <legend className="text-sm font-medium">Also show on every product in</legend>
            <div className="mt-2 flex max-h-48 flex-col gap-1.5 overflow-y-auto rounded-lg border border-border p-3">
              {!collections.data ? (
                <Skeleton className="h-16 w-full" />
              ) : collections.data.data.length === 0 ? (
                <p className="text-xs text-fg-muted">No collections yet.</p>
              ) : (
                collections.data.data.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--cf-color-primary)]"
                      checked={picked.includes(c.id)}
                      onChange={(e) =>
                        setPicked((p) =>
                          e.target.checked ? [...p, c.id] : p.filter((x) => x !== c.id),
                        )
                      }
                    />
                    {c.title}
                  </label>
                ))
              )}
            </div>
          </fieldset>
        </div>
      </Dialog>
      {label && (
        <ConfirmDialog
          open={confirm}
          title={`Delete “${label.name}”?`}
          description="It's taken off every product and collection that uses it."
          confirmLabel="Delete label"
          destructive
          pending={action.isPending}
          onConfirm={() =>
            action.mutate(
              { kind: "remove", id: label.id },
              {
                onSuccess: () => {
                  toast.success("Label deleted");
                  onClose();
                },
                onError: (e) => toast.error(e.message),
              },
            )
          }
          onClose={() => setConfirm(false)}
        />
      )}
    </>
  );
}
