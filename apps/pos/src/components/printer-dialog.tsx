"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Dialog, Field, Select } from "@cartforge/ui";
import { drawerBytes, testPageBytes } from "@/lib/escpos";
import {
  type PrinterKind,
  type PrinterSettings,
  PrinterError,
  loadPrinter,
  pickPrinter,
  savePrinter,
  sendToPrinter,
  supports,
} from "@/lib/printer";
import { useRegister } from "@/lib/use-register";

/**
 * Printer settings for this device (POS-4): print through the browser, or straight to a
 * thermal receipt printer over USB or Bluetooth (no print dialog, opens the cash drawer).
 */
export function PrinterDialog({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (s: PrinterSettings) => void;
}) {
  const { register, state } = useRegister();
  const [s, setS] = useState<PrinterSettings>(loadPrinter);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setS(loadPrinter());
    setError(null);
    setInfo(null);
  }, [open]);

  const run = async (what: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await what();
    } catch (err) {
      // Closing the browser's picker isn't an error worth showing.
      if (err instanceof Error && err.name === "NotFoundError") return;
      setError(err instanceof PrinterError || err instanceof Error ? err.message : "Failed.");
    } finally {
      setBusy(false);
    }
  };

  const connect = (kind: "usb" | "bluetooth") =>
    run(async () => {
      const picked = await pickPrinter(kind);
      const next = { ...s, kind, [kind]: picked } as PrinterSettings;
      setS(next);
      savePrinter(next);
      onSaved(next);
      setInfo(`Connected to ${picked?.name ?? "the printer"}.`);
    });

  const connected = s.kind === "usb" ? s.usb : s.kind === "bluetooth" ? s.bluetooth : null;
  const canDrawer = state.staff?.can_cash_drawer;

  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      title="Receipt printer"
      description="For this device only. USB and Bluetooth printing needs Chrome or Edge."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Close
          </Button>
          <Button
            disabled={busy}
            onClick={() => {
              savePrinter(s);
              onSaved(s);
              onClose();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Print receipts with">
          {({ id }) => (
            <Select
              id={id}
              value={s.kind}
              onChange={(e) => setS({ ...s, kind: e.target.value as PrinterKind })}
            >
              <option value="browser">The print dialog (any printer)</option>
              <option value="usb" disabled={!supports.usb()}>
                Receipt printer on USB{supports.usb() ? "" : " (not in this browser)"}
              </option>
              <option value="bluetooth" disabled={!supports.bluetooth()}>
                Receipt printer on Bluetooth{supports.bluetooth() ? "" : " (not in this browser)"}
              </option>
            </Select>
          )}
        </Field>
        {s.kind !== "browser" && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="flex-1">
                {connected ? (
                  <>
                    Printer: <strong>{connected.name}</strong>
                  </>
                ) : (
                  "No printer chosen yet."
                )}
              </span>
              <Button
                size="sm"
                variant="secondary"
                loading={busy}
                onClick={() => connect(s.kind as "usb" | "bluetooth")}
              >
                {connected ? "Choose another" : "Choose printer"}
              </Button>
            </div>
            <Field label="Paper width">
              {({ id }) => (
                <Select
                  id={id}
                  value={String(s.columns)}
                  onChange={(e) =>
                    setS({ ...s, columns: Number(e.target.value) as PrinterSettings["columns"] })
                  }
                >
                  <option value="48">80 mm (48 characters)</option>
                  <option value="42">80 mm, larger text (42 characters)</option>
                  <option value="32">58 mm (32 characters)</option>
                </Select>
              )}
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={s.drawer_on_cash}
                onChange={(e) => setS({ ...s, drawer_on_cash: e.target.checked })}
              />
              <span>
                Open the cash drawer after a cash sale
                <span className="block text-fg-muted">
                  The drawer plugs into the printer&apos;s drawer port (RJ11).
                </span>
              </span>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={!connected || busy}
                onClick={() =>
                  run(async () => {
                    await sendToPrinter(s, testPageBytes(s.columns, false));
                    setInfo("Test page sent.");
                  })
                }
              >
                Print a test page
              </Button>
              {canDrawer && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!connected || busy}
                  onClick={() =>
                    run(async () => {
                      await sendToPrinter(s, drawerBytes());
                      await register.recordAudit({ action: "drawer_opened", reason: "No sale" });
                      setInfo("Drawer opened. It's recorded in the activity log.");
                    })
                  }
                >
                  Open drawer
                </Button>
              )}
            </div>
          </>
        )}
        {info && <Alert tone="success" title={info} />}
        {error && <Alert tone="danger" title={error} />}
      </div>
    </Dialog>
  );
}
