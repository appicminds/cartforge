"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import type { PosStaffRow } from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  PageHeader,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import { usePosStaff, useRegisters, useRemovePosStaff, useSetPosStaff } from "@/lib/pos";

/**
 * Point of Sale → Staff PINs: who can sign in at a register. Selling also needs a role
 * that allows it (POS Cashier, POS Manager, Administrator or Owner) under Team.
 */
export default function PosStaffPage() {
  const staff = usePosStaff();
  const registers = useRegisters();
  const remove = useRemovePosStaff();
  const toast = useToast();
  const [editing, setEditing] = useState<PosStaffRow | null>(null);
  const [removing, setRemoving] = useState<PosStaffRow | null>(null);
  const regName = new Map(registers.data?.map((r) => [r.id, r.name]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Staff PINs"
        description="Your team signs in at a register with a PIN. It works offline, so keep PINs private."
      />
      <Card>
        {staff.isError ? (
          <div className="p-4">
            <Alert tone="danger" title="Couldn't load staff">
              {staff.error.message}
            </Alert>
          </div>
        ) : !staff.data ? (
          <Skeleton className="m-4 h-24" />
        ) : (
          <ul className="divide-y divide-border" aria-label="Staff">
            {staff.data.map((s) => (
              <li key={s.user_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {s.name}
                    {s.has_pin && <Badge tone="success">PIN set</Badge>}
                    {s.locked && <Badge tone="warning">Locked</Badge>}
                  </p>
                  <p className="truncate text-sm text-fg-muted">
                    {s.role_name}
                    {s.has_pin &&
                      ` · ${
                        s.register_ids.length
                          ? s.register_ids
                              .map((id) => regName.get(id) ?? "Archived register")
                              .join(", ")
                          : "All registers"
                      } · since ${formatDate(s.pin_set_at!)}`}
                  </p>
                  {!s.can_sell && (
                    <p className="text-xs text-warning">
                      Their role can&apos;t sell. Change it under{" "}
                      <Link href="/admin/settings/team" className="underline">
                        Team
                      </Link>
                      .
                    </p>
                  )}
                </div>
                <Button size="sm" variant="secondary" onClick={() => setEditing(s)}>
                  <KeyRound aria-hidden /> {s.has_pin ? "Change" : "Set PIN"}
                </Button>
                {s.has_pin && (
                  <Button size="sm" variant="ghost" onClick={() => setRemoving(s)}>
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <PinDialog
        target={editing}
        onClose={() => setEditing(null)}
        onSaved={(s) => {
          toast.success(`PIN saved for ${s.name}`);
          setEditing(null);
        }}
      />
      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.name}'s PIN?`}
        description="They can't sign in at any register once it next updates (within a few minutes when online)."
        confirmLabel="Remove PIN"
        destructive
        pending={remove.isPending}
        onConfirm={async () => {
          if (!removing) return;
          try {
            await remove.mutateAsync(removing.user_id);
            toast.success(`PIN removed for ${removing.name}`);
            setRemoving(null);
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : "Couldn't remove the PIN.");
          }
        }}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
}

function PinDialog({
  target,
  onClose,
  onSaved,
}: {
  target: PosStaffRow | null;
  onClose: () => void;
  onSaved: (s: PosStaffRow) => void;
}) {
  const save = useSetPosStaff();
  const registers = useRegisters();
  const [pin, setPin] = useState("");
  const [all, setAll] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setPin("");
    setAll(target.register_ids.length === 0);
    setChosen(target.register_ids);
    setError(null);
  }, [target]);

  const submit = async () => {
    if (!target) return;
    if (!target.has_pin && !pin) return setError("Choose a PIN of 4 to 6 digits.");
    setError(null);
    try {
      const saved = await save.mutateAsync({
        user_id: target.user_id,
        ...(pin && { pin }),
        register_ids: all ? [] : chosen,
      });
      onSaved(saved);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? (err.fields[0]?.message ?? err.message)
          : "Couldn't save the PIN.",
      );
    }
  };

  return (
    <Dialog
      open={Boolean(target)}
      onClose={() => !save.isPending && onClose()}
      title={`POS PIN for ${target?.name ?? ""}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={save.isPending}>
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
        {error && <Alert tone="danger" title={error} />}
        <Field
          label={target?.has_pin ? "New PIN" : "PIN"}
          hint={
            target?.has_pin
              ? "Leave empty to keep the current PIN. Setting one also unlocks a locked PIN."
              : "4 to 6 digits; not 1234 or the same digit repeated."
          }
        >
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={6}
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            />
          )}
        </Field>
        <fieldset className="flex flex-col gap-1.5 text-sm">
          <legend className="mb-1">Registers</legend>
          <label className="flex items-center gap-2">
            <input type="radio" checked={all} onChange={() => setAll(true)} /> All registers
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" checked={!all} onChange={() => setAll(false)} /> Only these:
          </label>
          {!all && (
            <div className="ml-6 flex flex-col gap-1">
              {registers.data?.map((r) => (
                <label key={r.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={chosen.includes(r.id)}
                    onChange={(e) =>
                      setChosen((c) =>
                        e.target.checked ? [...c, r.id] : c.filter((x) => x !== r.id),
                      )
                    }
                  />
                  {r.name} <span className="text-fg-muted">({r.location.name})</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
      </form>
    </Dialog>
  );
}
