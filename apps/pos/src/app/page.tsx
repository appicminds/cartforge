"use client";

import { useEffect, useState } from "react";
import { Download, Smartphone, Wifi, WifiOff } from "lucide-react";
import { Alert, Badge, Button, Card, CardBody, Field, Input } from "@cartforge/ui";
import { getDevice, pendingCount, persistStorage, type DeviceRecord } from "@/lib/db";
import { PAIRING_LENGTH } from "@/lib/pairing";
import { useOnline } from "@/lib/use-connection";
import { useInstall } from "@/lib/use-install";

type State =
  | { status: "loading" }
  | { status: "ready"; device: DeviceRecord | null; pending: number };

/**
 * The register's start screen (POS-0). It opens from the device's own storage, so it
 * shows even with no connection. Until this device is paired with a register it
 * explains how to pair; selling arrives with POS-1 (docs/POS.md §7).
 */
export default function RegisterHome() {
  const online = useOnline();
  const install = useInstall();
  const [state, setState] = useState<State>({ status: "loading" });
  const [code, setCode] = useState("");

  useEffect(() => {
    void persistStorage();
    Promise.all([getDevice(), pendingCount()])
      .then(([device, pending]) => setState({ status: "ready", device, pending }))
      .catch(() => setState({ status: "ready", device: null, pending: 0 }));
  }, []);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-border bg-surface px-4 py-3">
        <p className="font-semibold">ShopsYard POS</p>
        <Badge tone={online ? "success" : "warning"} aria-live="polite">
          {online ? (
            <>
              <Wifi aria-hidden className="mr-1 inline size-3.5" /> Online
            </>
          ) : (
            <>
              <WifiOff aria-hidden className="mr-1 inline size-3.5" /> Offline
            </>
          )}
        </Badge>
      </header>

      <main className="flex flex-1 items-center justify-center p-4">
        {state.status === "loading" ? null : state.device ? (
          <Card className="w-full max-w-md">
            <CardBody>
              <h1 className="text-xl font-semibold">{state.device.register_name}</h1>
              <p className="text-sm text-fg-muted">
                {state.device.store_name} · {state.device.location_name}
              </p>
              {state.pending > 0 && <p className="mt-3 text-sm">{state.pending} waiting to sync</p>}
            </CardBody>
          </Card>
        ) : (
          <Card className="w-full max-w-md">
            <CardBody>
              <div className="flex flex-col gap-5">
                <div>
                  <h1 className="text-xl font-semibold">Not paired</h1>
                  <p className="mt-1 text-sm text-fg-muted">
                    This device isn&apos;t connected to a register yet. In the ShopsYard admin, open
                    Point of Sale → Registers, choose a register and create a pairing code, then
                    type it here.
                  </p>
                </div>
                <form
                  className="flex flex-col gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                  }}
                >
                  <Field
                    label="Pairing code"
                    hint={`${PAIRING_LENGTH} letters and numbers, e.g. ABCD-2345`}
                  >
                    {({ id, describedBy }) => (
                      <Input
                        id={id}
                        aria-describedby={describedBy}
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        className="text-center text-lg tracking-widest"
                        value={code}
                        disabled
                        onChange={(e) => setCode(e.target.value)}
                      />
                    )}
                  </Field>
                  <Button type="submit" disabled>
                    Pair this device
                  </Button>
                  <Alert tone="info" title="Pairing isn't available yet">
                    Registers can be paired once Point of Sale is switched on for your store.
                  </Alert>
                </form>
                {!install.installed && (
                  <div className="flex flex-col gap-2 border-t border-border pt-4">
                    <p className="flex items-center gap-2 text-sm font-medium">
                      <Smartphone aria-hidden className="size-4" /> Install on this device
                    </p>
                    {install.canPrompt ? (
                      <Button variant="secondary" onClick={() => void install.install()}>
                        <Download aria-hidden /> Install ShopsYard POS
                      </Button>
                    ) : (
                      <p className="text-sm text-fg-muted">
                        For a full-screen register that opens without internet, add this page to
                        your home screen: on iPad or iPhone tap Share → Add to Home Screen; in
                        Chrome or Edge use Install app from the browser menu.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </CardBody>
          </Card>
        )}
      </main>
    </div>
  );
}
