"use client";

import { useState } from "react";
import type { LabelView } from "@cartforge/types";
import {
  Alert,
  Button,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Select,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { useCollections } from "@/lib/catalog";
import { AUTO_RULES, LABEL_STYLE_CLASS, useLabelAction } from "@/lib/labels";

/** A label as shoppers see it (small caps, tracked), in the admin. */
export function LabelChip({
  name,
  style,
  bg,
  fg,
}: {
  name: string;
  style: LabelView["style"];
  bg?: string | null;
  fg?: string | null;
}) {
  const custom = style === "custom" && bg && fg;
  return (
    <span
      className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-[0.65rem] font-medium uppercase tracking-[0.14em] ${custom ? "" : LABEL_STYLE_CLASS[style === "custom" ? "neutral" : style]}`}
      style={custom ? { background: bg, color: fg } : undefined}
    >
      {name}
    </span>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;

/** A color swatch plus its hex code; either can be edited. */
function ColorField({
  label,
  value,
  onChange,
  testId,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  testId: string;
}) {
  const [text, setText] = useState(value);
  return (
    <Field label={label}>
      {(f) => (
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label={`${label} color`}
            value={HEX.test(value) ? value : "#000000"}
            onChange={(e) => {
              onChange(e.target.value);
              setText(e.target.value);
            }}
            className="h-8 w-10 shrink-0 cursor-pointer rounded border border-border-strong bg-surface p-0.5"
          />
          <Input
            id={f.id}
            data-testid={testId}
            value={text}
            maxLength={7}
            invalid={!HEX.test(text)}
            onChange={(e) => {
              setText(e.target.value);
              if (HEX.test(e.target.value)) onChange(e.target.value);
            }}
            className="font-mono uppercase"
          />
        </div>
      )}
    </Field>
  );
}

const STYLES: { v: LabelView["style"]; l: string }[] = [
  { v: "neutral", l: "Neutral (light grey)" },
  { v: "tint", l: "Soft tint (sale color)" },
  { v: "dark", l: "Dark" },
  { v: "custom", l: "Custom colors" },
];

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function labelWhere(l: LabelView): string {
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

/**
 * Create or edit a label: its text, how it looks (a theme style or custom colors), whether
 * it's on, and the collections whose products all show it. `collectionId` pre-ticks a
 * collection (adding a label from a collection's page).
 */
export function LabelDialog({
  label,
  onClose,
  collectionId,
  onSaved,
}: {
  label: LabelView | null;
  onClose: () => void;
  collectionId?: string;
  onSaved?: (label: LabelView) => void;
}) {
  const action = useLabelAction();
  const toast = useToast();
  const collections = useCollections({ page_size: 100 });
  const [name, setName] = useState(label?.name ?? "");
  const [style, setStyle] = useState<LabelView["style"]>(label?.style ?? "neutral");
  const [enabled, setEnabled] = useState(label?.enabled ?? true);
  const [days, setDays] = useState(String(label?.days ?? ""));
  const [picked, setPicked] = useState<string[]>(
    label?.collection_ids ?? (collectionId ? [collectionId] : []),
  );
  const [bg, setBg] = useState(label?.bg_color ?? "#f2e6dc");
  const [fg, setFg] = useState(label?.text_color ?? "#8c5539");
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
          bg_color: style === "custom" ? bg : null,
          text_color: style === "custom" ? fg : null,
          enabled,
          days: auto && label.days !== null ? d : null,
          collection_ids: picked,
          translations: label?.translations ?? {},
        },
      },
      {
        onSuccess: (saved) => {
          toast.success(label ? "Label saved" : "Label added");
          if (saved) onSaved?.(saved as LabelView);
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
            ? `Automatic: ${labelWhere(label).toLowerCase()}.`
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
          {style === "custom" && (
            <div className="grid grid-cols-2 gap-3">
              <ColorField label="Background" value={bg} onChange={setBg} testId="label-bg" />
              <ColorField label="Text" value={fg} onChange={setFg} testId="label-fg" />
            </div>
          )}
          <div className="flex items-center gap-2 text-sm text-fg-muted">
            Preview:{" "}
            <LabelChip
              name={name || "Label"}
              style={style}
              bg={style === "custom" ? bg : null}
              fg={style === "custom" ? fg : null}
            />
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
            <legend className="text-sm font-medium">
              Show on every product in these collections{" "}
              <span className="font-normal text-fg-muted">(optional)</span>
            </legend>
            <p className="mt-0.5 text-xs text-fg-muted">
              Tick as many as you like. You can also add or remove labels from each
              collection&apos;s page.
            </p>
            <div className="mt-2 flex max-h-48 flex-col gap-1.5 overflow-y-auto rounded-lg border border-border p-3">
              {!collections.data ? (
                <Skeleton className="h-16 w-full" />
              ) : collections.data.data.length === 0 ? (
                <p className="text-xs text-fg-muted">No collections yet.</p>
              ) : (
                [...collections.data.data]
                  .sort((a, b) => Number(b.id === collectionId) - Number(a.id === collectionId))
                  .map((c) => (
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
