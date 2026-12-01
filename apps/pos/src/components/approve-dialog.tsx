"use client";

import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { PosStaffAccess } from "@cartforge/types";
import { Alert, Button, Dialog, Input } from "@cartforge/ui";
import { verifyPin } from "@/lib/pin";
import { useRegister } from "@/lib/use-register";

/**
 * A manager approves at the till with their own PIN (POS-2): checked on the device, so it
 * works offline. Managers are staff whose role has pos.manage.
 */
export function ApproveDialog({
  open,
  what,
  onClose,
  onApproved,
}: {
  open: boolean;
  /** What needs approving, e.g. "A discount of Rs 500". */
  what: string;
  onClose: () => void;
  onApproved: (manager: PosStaffAccess) => void;
}) {
  const { state } = useRegister();
  const managers = state.device?.bootstrap.staff.filter((s) => s.can_approve) ?? [];
  const [who, setWho] = useState<PosStaffAccess | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!open) return;
    setWho(managers.length === 1 ? managers[0]! : null);
    setPin("");
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when it opens
  }, [open]);

  const check = async () => {
    if (!who) return;
    setChecking(true);
    const ok = await verifyPin(pin, who.pin_hash);
    setChecking(false);
    if (!ok) {
      setPin("");
      return setError("That PIN isn't right.");
    }
    onApproved(who);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Manager approval"
      description={`${what} needs a manager.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!who || pin.length < 4} loading={checking} onClick={() => void check()}>
            <ShieldCheck aria-hidden /> Approve
          </Button>
        </>
      }
    >
      {managers.length === 0 ? (
        <Alert tone="warning" title="No manager can sign in at this register">
          Give a manager (a role with Point of Sale management) a PIN under Point of Sale → Staff
          PINs.
        </Alert>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void check();
          }}
        >
          <div className="flex flex-wrap gap-2" role="group" aria-label="Manager">
            {managers.map((m) => (
              <Button
                key={m.id}
                type="button"
                variant={who?.id === m.id ? "primary" : "secondary"}
                aria-pressed={who?.id === m.id}
                onClick={() => {
                  setWho(m);
                  setError(null);
                }}
              >
                {m.name}
              </Button>
            ))}
          </div>
          {error && <Alert tone="danger" title={error} />}
          <Input
            aria-label="Manager PIN"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            className="h-12 text-center text-2xl tracking-[0.5em]"
            maxLength={6}
            value={pin}
            onChange={(e) => {
              setError(null);
              setPin(e.target.value.replace(/\D/g, "").slice(0, 6));
            }}
          />
        </form>
      )}
    </Dialog>
  );
}
