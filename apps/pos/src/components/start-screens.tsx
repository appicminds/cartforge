"use client";

import { useState } from "react";
import { Delete, Download, Lock, Smartphone } from "lucide-react";
import type { PosStaffAccess } from "@cartforge/types";
import { Alert, Button, Card, CardBody, Field, Input } from "@cartforge/ui";
import { ApiError, OfflineError } from "@/lib/api";
import { moneyFor } from "@/lib/money";
import { normalizePairingCode, PAIRING_LENGTH } from "@/lib/pairing";
import { MAX_PIN_ATTEMPTS, PIN_LOCK_MS, verifyPin } from "@/lib/pin";
import { useInstall } from "@/lib/use-install";
import { useRegister } from "@/lib/use-register";

const big = "h-12 text-base";

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardBody>{children}</CardBody>
      </Card>
    </main>
  );
}

/** First run: pair this device with a register using the code from the admin. */
export function PairScreen() {
  const { register } = useRegister();
  const install = useInstall();
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const normal = normalizePairingCode(code);
    if (!normal)
      return setError(`Codes are ${PAIRING_LENGTH} letters and numbers, e.g. ABCD-2345.`);
    setBusy(true);
    setError(null);
    try {
      await register.pair(normal, label.trim() || undefined);
    } catch (err) {
      setError(
        err instanceof OfflineError
          ? "No connection. Pairing needs the internet once; after that the register works offline."
          : err instanceof ApiError
            ? err.message
            : "Couldn't pair this device.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Centered>
      <div className="flex flex-col gap-5">
        <div>
          <h1 className="text-xl font-semibold">Not paired</h1>
          <p className="mt-1 text-sm text-fg-muted">
            In the ShopsYard admin, open Point of Sale → Registers, choose Pair a device, then type
            the code here.
          </p>
        </div>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {error && <Alert tone="danger" title={error} />}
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
                className={`${big} text-center font-mono tracking-widest`}
                value={code}
                maxLength={12}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            )}
          </Field>
          <Field label="Name this device" hint="Optional, e.g. Front counter iPad">
            {({ id, describedBy }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={label}
                maxLength={80}
                onChange={(e) => setLabel(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" className={big} loading={busy}>
            Pair this device
          </Button>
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
                For a full-screen register that opens without internet, add this page to your home
                screen: on iPad or iPhone tap Share → Add to Home Screen; in Chrome or Edge use
                Install app from the browser menu.
              </p>
            )}
          </div>
        )}
      </div>
    </Centered>
  );
}

/** The admin signed this device out (or archived its register). */
export function RevokedScreen() {
  const { register, state } = useRegister();
  const [sure, setSure] = useState(false);
  return (
    <Centered>
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">This register was signed out</h1>
        <p className="text-sm text-fg-muted">
          Someone signed this device out in the admin, or archived its register. Pair it again with
          a new code to keep selling.
        </p>
        {state.pending > 0 && (
          <Alert tone="warning" title={`${state.pending} sales or shift records were not sent`}>
            They can no longer be sent from this device. Note them down from the receipts before you
            continue.
          </Alert>
        )}
        {state.pending > 0 && !sure ? (
          <Button variant="secondary" className={big} onClick={() => setSure(true)}>
            I&apos;ve noted them
          </Button>
        ) : (
          <Button className={big} onClick={() => void register.forget()}>
            Pair this device again
          </Button>
        )}
      </div>
    </Centered>
  );
}

const attempts = new Map<string, { count: number; until: number }>();

/** Who's at the till: pick your name, enter your PIN (checked on the device, offline). */
export function LockScreen() {
  const { register, state } = useRegister();
  const boot = state.device!.bootstrap;
  const [who, setWho] = useState<PosStaffAccess | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const enter = async (value: string) => {
    if (!who) return;
    const a = attempts.get(who.id) ?? { count: 0, until: 0 };
    if (a.until > Date.now()) {
      setPin("");
      return setError("Too many wrong PINs. Try again in a few minutes, or ask a manager.");
    }
    setChecking(true);
    const ok = await verifyPin(value, who.pin_hash);
    setChecking(false);
    if (ok) {
      attempts.delete(who.id);
      register.signIn(who);
      return;
    }
    a.count += 1;
    if (a.count >= MAX_PIN_ATTEMPTS) a.until = Date.now() + PIN_LOCK_MS;
    attempts.set(who.id, a);
    setPin("");
    setError(
      a.until > Date.now()
        ? "Too many wrong PINs. Try again in a few minutes, or ask a manager."
        : "That PIN isn't right.",
    );
  };

  const press = (d: string) => {
    if (checking) return;
    setError(null);
    const next = (pin + d).slice(0, 6);
    setPin(next);
  };

  if (!boot.staff.length) {
    return (
      <Centered>
        <h1 className="text-xl font-semibold">No staff can sign in yet</h1>
        <p className="mt-2 text-sm text-fg-muted">
          In the admin, open Point of Sale → Staff PINs and give someone a PIN. The register picks
          it up within a few minutes when it&apos;s online.
        </p>
        <Button variant="secondary" className="mt-4" onClick={() => void register.sync()}>
          Check again
        </Button>
      </Centered>
    );
  }

  if (!who) {
    return (
      <Centered>
        <h1 className="mb-1 text-xl font-semibold">{boot.register.name}</h1>
        <p className="mb-4 text-sm text-fg-muted">Who&apos;s selling?</p>
        <div className="grid grid-cols-2 gap-2" role="list" aria-label="Staff">
          {boot.staff.map((s) => (
            <Button
              key={s.id}
              role="listitem"
              variant="secondary"
              className={`${big} justify-start`}
              onClick={() => {
                setWho(s);
                setPin("");
                setError(null);
              }}
            >
              {s.name}
            </Button>
          ))}
        </div>
      </Centered>
    );
  }

  return (
    <Centered>
      <div className="flex flex-col items-center gap-4">
        <p className="flex items-center gap-2 text-lg font-semibold">
          <Lock aria-hidden className="size-4" /> {who.name}
        </p>
        <form
          className="w-full"
          onSubmit={(e) => {
            e.preventDefault();
            if (pin.length >= 4) void enter(pin);
          }}
        >
          <Input
            aria-label="PIN"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            className={`${big} text-center text-2xl tracking-[0.5em]`}
            value={pin}
            maxLength={6}
            onChange={(e) => {
              setError(null);
              setPin(e.target.value.replace(/\D/g, "").slice(0, 6));
            }}
          />
        </form>
        {error && <Alert tone="danger" title={error} />}
        <div className="grid w-full grid-cols-3 gap-2" role="group" aria-label="PIN pad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <Button key={d} variant="secondary" className="h-14 text-xl" onClick={() => press(d)}>
              {d}
            </Button>
          ))}
          <Button variant="ghost" className="h-14" onClick={() => setWho(null)}>
            Back
          </Button>
          <Button variant="secondary" className="h-14 text-xl" onClick={() => press("0")}>
            0
          </Button>
          <Button
            variant="ghost"
            className="h-14"
            aria-label="Delete digit"
            onClick={() => setPin((p) => p.slice(0, -1))}
          >
            <Delete aria-hidden />
          </Button>
        </div>
        <Button
          className={`${big} w-full`}
          disabled={pin.length < 4}
          loading={checking}
          onClick={() => void enter(pin)}
        >
          Sign in
        </Button>
      </div>
    </Centered>
  );
}

/** Start of a cashier session: count the cash in the drawer. */
export function OpenShiftScreen() {
  const { register, state } = useRegister();
  const boot = state.device!.bootstrap;
  const m = moneyFor(boot.store);
  const [float, setFloat] = useState(() => m.input(boot.register.default_float_minor));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = async () => {
    const amount = float.trim() ? m.parse(float) : 0;
    if (amount === null || Number.isNaN(amount) || amount < 0)
      return setError("Enter the cash in the drawer, or 0.");
    setBusy(true);
    await register.openShift(amount);
    setBusy(false);
  };

  return (
    <Centered>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void open();
        }}
      >
        <div>
          <h1 className="text-xl font-semibold">Open a shift</h1>
          <p className="mt-1 text-sm text-fg-muted">
            {state.staff?.name}, count the cash in the drawer before your first sale.
          </p>
        </div>
        {error && <Alert tone="danger" title={error} />}
        <Field label={`Cash in the drawer (${m.currency})`}>
          {({ id }) => (
            <Input
              id={id}
              inputMode="decimal"
              autoFocus
              className={`${big} text-right text-xl tabular-nums`}
              value={float}
              onChange={(e) => setFloat(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" className={big} loading={busy}>
          Open shift
        </Button>
        <Button type="button" variant="ghost" onClick={() => register.lock()}>
          Not you? Lock the register
        </Button>
      </form>
    </Centered>
  );
}
