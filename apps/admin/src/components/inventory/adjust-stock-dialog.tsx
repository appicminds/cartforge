"use client";

import { useEffect, useId, useState } from "react";
import { ADJUSTMENT_REASONS } from "@cartforge/validation";
import {
  Alert,
  Button,
  Dialog,
  Field,
  Input,
  Select,
  Tabs,
  Textarea,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { REASON_LABEL, useActiveLocations, useAdjustStock } from "@/lib/inventory";

export interface AdjustTarget {
  variant_id: string;
  label: string;
  /** On hand at `location_id`, or over all active locations when it is left out. */
  on_hand: number;
  /** The location being adjusted; left out, the dialog lets you pick one. */
  location_id?: string;
  /** On hand at each location, when the caller knows it. */
  levels?: { location_id: string; on_hand: number }[];
}

type Mode = "delta" | "set";

/**
 * Stock adjustment (PRD §9.2): quantity change or counted quantity, location,
 * mandatory reason. Never edits "available" directly.
 */
export function AdjustStockDialog({
  target,
  onClose,
}: {
  target: AdjustTarget | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const adjust = useAdjustStock();
  const noteId = useId();
  const [mode, setMode] = useState<Mode>("delta");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState<(typeof ADJUSTMENT_REASONS)[number]>("received");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const locations = useActiveLocations().data ?? [];
  const pickable = Boolean(target && !target.location_id && locations.length > 1);
  const [loc, setLoc] = useState<string | undefined>(undefined);
  const locationId = target?.location_id ?? loc ?? locations[0]?.id;

  // A fresh form each time the dialog opens, or for another variant: not when the caller
  // re-renders with an equal target (the product reloading), which would wipe what was typed.
  const opened = target ? `${target.variant_id}:${target.location_id ?? ""}` : null;
  useEffect(() => {
    if (!opened) return;
    setLoc(undefined);
    setMode("delta");
    setQty("");
    setReason("received");
    setNote("");
    setError(null);
  }, [opened]);

  const n = qty.trim() === "" ? null : Number(qty);
  const valid = n !== null && Number.isInteger(n) && (mode === "set" ? n >= 0 : n !== 0);
  // The count at the chosen location, when it's known.
  const current = !target
    ? null
    : target.location_id || locations.length <= 1
      ? target.on_hand
      : (target.levels?.find((l) => l.location_id === locationId)?.on_hand ?? null);
  const after =
    target && valid ? (mode === "set" ? n! : current === null ? null : current + n!) : null;
  const locationName = locations.find((l) => l.id === locationId)?.name;

  const submit = async () => {
    if (!target || !valid) {
      setError(
        mode === "set"
          ? "Enter the counted quantity (0 or more)."
          : "Enter a whole number, e.g. 5 or -2.",
      );
      return;
    }
    setError(null);
    try {
      await adjust.mutateAsync({
        variant_id: target.variant_id,
        ...(locationId && { location_id: locationId }),
        mode,
        quantity: n!,
        reason,
        ...(note.trim() && { note: note.trim() }),
      });
      toast.success(
        after === null
          ? `Stock updated: ${target.label}`
          : `Stock updated: ${target.label} now ${after}${pickable && locationName ? ` at ${locationName}` : ""}`,
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? (err.fields[0]?.message ?? err.message)
          : "Couldn't update stock.",
      );
    }
  };

  return (
    <Dialog
      open={Boolean(target)}
      onClose={() => !adjust.isPending && onClose()}
      title="Adjust stock"
      description={
        target
          ? `${target.label} · ${target.on_hand} on hand${pickable ? " across all locations" : ""}`
          : undefined
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={adjust.isPending}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={adjust.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Tabs<Mode>
          label="Adjustment type"
          value={mode}
          onChange={(m) => {
            setMode(m);
            setReason(m === "set" ? "correction" : "received");
          }}
          items={[
            { value: "delta", label: "Add or remove" },
            { value: "set", label: "Set counted quantity" },
          ]}
        />
        {error && <Alert tone="danger" title={error} />}
        {pickable && (
          <Field label="Location" hint={current === null ? undefined : `${current} on hand here.`}>
            {({ id, describedBy }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                value={locationId}
                onChange={(e) => setLoc(e.target.value)}
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field
            label={mode === "set" ? "Counted quantity" : "Change by"}
            hint={mode === "delta" ? "Use a minus sign to remove, e.g. -2" : undefined}
          >
            {({ id, describedBy }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                inputMode="numeric"
                autoFocus
                value={qty}
                onChange={(e) => setQty(e.target.value.replace(/[^\d-]/g, ""))}
                placeholder={mode === "set" ? "0" : "+5"}
              />
            )}
          </Field>
          <div className="flex flex-col gap-1">
            <span className="text-sm text-fg">New on hand</span>
            <span
              className="flex h-8 items-center text-sm font-semibold tabular-nums"
              aria-live="polite"
            >
              {after === null ? "—" : after}
              {after !== null && after < 0 && (
                <span className="ml-2 text-xs font-normal text-danger">below zero</span>
              )}
            </span>
          </div>
        </div>
        <Field label="Reason">
          {({ id }) => (
            <Select
              id={id}
              value={reason}
              onChange={(e) => setReason(e.target.value as typeof reason)}
            >
              {ADJUSTMENT_REASONS.map((r) => (
                <option key={r} value={r}>
                  {REASON_LABEL[r]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="flex flex-col gap-1">
          <label htmlFor={noteId} className="text-sm text-fg">
            Note{" "}
            {reason === "other" ? (
              <span className="text-danger">*</span>
            ) : (
              <span className="text-fg-subtle">(optional)</span>
            )}
          </label>
          <Textarea
            id={noteId}
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            className="min-h-16"
          />
        </div>
      </form>
    </Dialog>
  );
}
