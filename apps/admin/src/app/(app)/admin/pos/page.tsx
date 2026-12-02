"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Archive, MonitorSmartphone, MoreHorizontal, Pencil, Plus, Smartphone } from "lucide-react";
import {
  PERMISSIONS,
  type PosPairingCode,
  type PosRegisterSummary,
  type PosTenderKind,
} from "@cartforge/types";
import { formatMoney, minorToDecimalString, parseMoneyToMinor } from "@cartforge/validation";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  Input,
  Menu,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { useLocations } from "@/lib/locations";
import {
  TENDER_LABEL,
  useArchiveRegister,
  usePairingCode,
  useRefreshDevice,
  useRegisters,
  useRevokeDevice,
  useSaveRegister,
} from "@/lib/pos";
import { useSession } from "@/lib/session";
import { useStoreSettings } from "@/lib/store";

/** A device that synced in the last 5 minutes counts as online. */
const ONLINE_MS = 5 * 60_000;

/**
 * Point of Sale → Registers (docs/POS.md §2): tills in your shops, the tablets paired
 * with them, and pairing new ones.
 */
export default function RegistersPage() {
  const { can } = useSession();
  const canManage = can(PERMISSIONS.POS_MANAGE);
  const registers = useRegisters();
  const locations = useLocations();
  const currency = useStoreSettings().data?.currency ?? "USD";
  const archive = useArchiveRegister();
  const revoke = useRevokeDevice();
  const refreshDevice = useRefreshDevice();
  const toast = useToast();
  const [editing, setEditing] = useState<PosRegisterSummary | "new" | null>(null);
  const [pairing, setPairing] = useState<PosRegisterSummary | null>(null);
  const [archiving, setArchiving] = useState<PosRegisterSummary | null>(null);
  const [revoking, setRevoking] = useState<{ id: string; label: string } | null>(null);

  if (!canManage) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Point of Sale" />
        <Alert tone="info" title="Not available for your role">
          Ask a store owner or administrator to give you the POS Manager role.
        </Alert>
      </div>
    );
  }

  const hasShop = (locations.data?.length ?? 0) > 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Registers"
        description="Tills in your shops. Each register sells from its shop's stock."
        primaryAction={
          <Button onClick={() => setEditing("new")} disabled={!hasShop}>
            <Plus aria-hidden /> Add register
          </Button>
        }
      />
      <Alert tone="info" title="How to set up a register">
        Add a register for the shop, then choose <strong>Pair a device</strong> and type the code on
        the tablet or computer at{" "}
        <span className="font-mono">
          {typeof window === "undefined" ? "" : window.location.origin}/pos
        </span>
        . Give your staff a PIN under{" "}
        <Link href="/admin/pos/staff" className="underline">
          Staff PINs
        </Link>
        .
      </Alert>
      {registers.isError ? (
        <Alert tone="danger" title="Couldn't load registers">
          {registers.error.message}
        </Alert>
      ) : !registers.data ? (
        <Skeleton className="h-32" />
      ) : registers.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={<MonitorSmartphone />}
            title="No registers yet"
            description="Add a register for each till in your shops."
            action={
              <Button onClick={() => setEditing("new")} disabled={!hasShop}>
                <Plus aria-hidden /> Add register
              </Button>
            }
          />
        </Card>
      ) : (
        <ul className="flex flex-col gap-4" aria-label="Registers">
          {registers.data.map((r) => (
            <li key={r.id}>
              <Card>
                <CardBody>
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="flex flex-wrap items-center gap-2 font-semibold">
                        {r.name} <Badge>{r.code}</Badge>
                      </h2>
                      <p className="text-sm text-fg-muted">
                        {r.location.name} · {r.tenders.map((t) => TENDER_LABEL[t]).join(", ")} ·
                        float {formatMoney(r.default_float_minor, currency)}
                      </p>
                    </div>
                    <Button variant="secondary" onClick={() => setPairing(r)}>
                      <Smartphone aria-hidden /> Pair a device
                    </Button>
                    <Menu
                      label={`Actions for ${r.name}`}
                      trigger={<MoreHorizontal aria-hidden className="size-4" />}
                      items={[
                        {
                          label: "Edit",
                          icon: <Pencil aria-hidden />,
                          onSelect: () => setEditing(r),
                        },
                        {
                          label: "Archive",
                          icon: <Archive aria-hidden />,
                          destructive: true,
                          onSelect: () => setArchiving(r),
                        },
                      ]}
                    />
                  </div>
                  {r.devices.length > 0 ? (
                    <ul
                      className="mt-3 divide-y divide-border border-t border-border"
                      aria-label={`Devices on ${r.name}`}
                    >
                      {r.devices.map((d) => {
                        const online =
                          d.last_seen_at && Date.now() - Date.parse(d.last_seen_at) < ONLINE_MS;
                        return (
                          <li key={d.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                            <span
                              aria-hidden
                              className={`size-2 rounded-full ${online ? "bg-success" : "bg-border-strong"}`}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="font-medium">{d.label}</span>
                              <span className="block text-xs text-fg-muted">
                                Receipts {d.receipt_prefix}-… ·{" "}
                                {d.last_seen_at
                                  ? `${online ? "Online" : "Last seen"} ${formatDateTime(d.last_seen_at)}`
                                  : "Not seen yet"}
                                {d.app_version && <> · App {d.app_version}</>}
                              </span>
                              {d.pending_events > 0 && (
                                <span className="block text-xs text-warning">
                                  {d.pending_events === 1
                                    ? "1 sale or change waiting to sync"
                                    : `${d.pending_events} sales or changes waiting to sync`}
                                </span>
                              )}
                              {d.refresh_requested_at && (
                                <span className="block text-xs text-fg-muted">
                                  Refresh asked for {formatDateTime(d.refresh_requested_at)}: it
                                  reloads at its next contact.
                                </span>
                              )}
                            </span>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={refreshDevice.isPending}
                              onClick={() =>
                                refreshDevice.mutate(d.id, {
                                  onSuccess: () =>
                                    toast.success(
                                      `${d.label} will reload its products and settings`,
                                    ),
                                  onError: (e) =>
                                    toast.error(
                                      e instanceof ApiError
                                        ? e.message
                                        : "Couldn't ask for a refresh.",
                                    ),
                                })
                              }
                            >
                              Refresh
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setRevoking({ id: d.id, label: d.label })}
                            >
                              Sign out
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="mt-3 border-t border-border pt-3 text-sm text-fg-muted">
                      No devices yet.
                    </p>
                  )}
                </CardBody>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <RegisterDialog
        target={editing}
        currency={currency}
        onClose={() => setEditing(null)}
        onSaved={(r, created) => {
          toast.success(created ? `${r.name} added` : `${r.name} saved`);
          setEditing(null);
          if (created) setPairing(r);
        }}
      />
      <PairDialog register={pairing} onClose={() => setPairing(null)} />
      <ConfirmDialog
        open={Boolean(archiving)}
        title={`Archive ${archiving?.name}?`}
        description="Its devices are signed out at once, including any sales they haven't sent yet. Make sure each device shows nothing waiting to sync first."
        confirmLabel="Archive"
        destructive
        pending={archive.isPending}
        onConfirm={async () => {
          if (!archiving) return;
          try {
            await archive.mutateAsync(archiving.id);
            toast.success(`${archiving.name} archived`);
            setArchiving(null);
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : "Couldn't archive the register.");
          }
        }}
        onClose={() => setArchiving(null)}
      />
      <ConfirmDialog
        open={Boolean(revoking)}
        title={`Sign out ${revoking?.label}?`}
        description="Use this for a lost or replaced device. It stops working at once; sales it hasn't sent yet can no longer be sent. To use it again, pair it with a new code."
        confirmLabel="Sign out"
        destructive
        pending={revoke.isPending}
        onConfirm={async () => {
          if (!revoking) return;
          try {
            await revoke.mutateAsync(revoking.id);
            toast.success(`${revoking.label} signed out`);
            setRevoking(null);
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : "Couldn't sign the device out.");
          }
        }}
        onClose={() => setRevoking(null)}
      />
    </div>
  );
}

function PairDialog({
  register,
  onClose,
}: {
  register: PosRegisterSummary | null;
  onClose: () => void;
}) {
  const pairing = usePairingCode();
  const [code, setCode] = useState<PosPairingCode | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const create = pairing.mutate;

  useEffect(() => {
    if (!register) return;
    setCode(null);
    create(register.id, { onSuccess: setCode });
  }, [register, create]);

  useEffect(() => {
    if (!code) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [code]);

  const left = code ? Math.max(0, Math.floor((Date.parse(code.expires_at) - now) / 1000)) : 0;
  const url = typeof window === "undefined" ? "/pos" : `${window.location.origin}/pos`;

  return (
    <Dialog
      open={Boolean(register)}
      onClose={onClose}
      title={`Pair a device with ${register?.name ?? ""}`}
      description="On the tablet or computer at the till:"
      footer={
        <>
          {code && left === 0 && register && (
            <Button variant="secondary" onClick={() => create(register.id, { onSuccess: setCode })}>
              New code
            </Button>
          )}
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm">
        <li>
          Open <span className="font-mono">{url}</span> in Chrome, Edge or Safari.
        </li>
        <li>Type this code and choose Pair this device.</li>
        <li>Install it when asked, so the register opens full-screen and works offline.</li>
      </ol>
      {pairing.isError ? (
        <Alert tone="danger" title="Couldn't create a code">
          {pairing.error.message}
        </Alert>
      ) : !code ? (
        <Skeleton className="h-16" />
      ) : (
        <div className="rounded-xl border border-border bg-surface-sunken p-4 text-center">
          <p
            className="font-mono text-4xl font-bold tracking-[0.2em]"
            data-testid="pairing-code"
            aria-label={`Pairing code ${code.code.split("").join(" ")}`}
          >
            {code.code.slice(0, 4)}-{code.code.slice(4)}
          </p>
          <p className="mt-2 text-sm text-fg-muted" aria-live="polite">
            {left > 0
              ? `Works once, for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} more`
              : "This code has expired."}
          </p>
        </div>
      )}
    </Dialog>
  );
}

function RegisterDialog({
  target,
  currency,
  onClose,
  onSaved,
}: {
  target: PosRegisterSummary | "new" | null;
  currency: string;
  onClose: () => void;
  onSaved: (r: PosRegisterSummary, created: boolean) => void;
}) {
  const save = useSaveRegister();
  const locations = useLocations();
  const existing = target && target !== "new" ? target : null;
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [locationId, setLocationId] = useState("");
  const [tenders, setTenders] = useState<PosTenderKind[]>(["cash", "card", "wallet"]);
  const [float, setFloat] = useState("");
  const [wallet, setWallet] = useState({
    account_title: "",
    jazzcash: "",
    easypaisa: "",
    raast_id: "",
    iban: "",
  });
  const [header, setHeader] = useState("");
  const [maxDiscount, setMaxDiscount] = useState("10");
  const [autoPrint, setAutoPrint] = useState(false);
  const [footer, setFooter] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  // Fill the form when it opens (not on background refreshes, which would wipe typing).
  useEffect(() => {
    if (!target) return;
    setName(existing?.name ?? "");
    setCode(existing?.code ?? "");
    setLocationId(existing?.location.id ?? "");
    setTenders(existing?.tenders ?? ["cash", "card", "wallet"]);
    setFloat(existing ? minorToDecimalString(existing.default_float_minor, currency) : "");
    setWallet({
      account_title: existing?.wallet_details.account_title ?? "",
      jazzcash: existing?.wallet_details.jazzcash ?? "",
      easypaisa: existing?.wallet_details.easypaisa ?? "",
      raast_id: existing?.wallet_details.raast_id ?? "",
      iban: existing?.wallet_details.iban ?? "",
    });
    setHeader(existing?.receipt_header ?? "");
    setMaxDiscount(String((existing?.max_discount_bps ?? 1000) / 100));
    setAutoPrint(existing?.auto_print ?? false);
    setFooter(existing?.receipt_footer ?? "");
    setErrors({});
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the dialog opens
  }, [target]);

  // A new register defaults to the first shop once locations have loaded.
  const shops = locations.data;
  useEffect(() => {
    if (!target || locationId || !shops?.length) return;
    setLocationId((shops.find((l) => l.kind === "shop") ?? shops[0])!.id);
  }, [target, locationId, shops]);

  const submit = async () => {
    const floatMinor = float.trim() ? parseMoneyToMinor(float, currency) : 0;
    if (floatMinor === null) return setErrors({ default_float_minor: "Enter an amount" });
    setErrors({});
    setError(null);
    const body = {
      name: name.trim(),
      code: code.trim(),
      location_id: locationId,
      tenders,
      default_float_minor: floatMinor,
      wallet_details: wallet,
      max_discount_bps: Math.round(Math.min(100, Math.max(0, Number(maxDiscount) || 0)) * 100),
      auto_print: autoPrint,
      receipt_header: header.trim() || (existing ? null : undefined),
      receipt_footer: footer.trim() || (existing ? null : undefined),
    };
    try {
      const saved = await save.mutateAsync({ id: existing?.id, body });
      onSaved(saved, !existing);
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) {
        setErrors(
          Object.fromEntries(
            err.fields.map((f) => [f.path.replace(/^wallet_details\./, ""), f.message]),
          ),
        );
      } else {
        setError(err instanceof ApiError ? err.message : "Couldn't save the register.");
      }
    }
  };

  const walletOn = tenders.includes("wallet");

  return (
    <Dialog
      open={Boolean(target)}
      onClose={() => !save.isPending && onClose()}
      title={existing ? `Edit ${existing.name}` : "Add register"}
      className="w-[min(40rem,calc(100vw-2rem))]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={save.isPending}>
            {existing ? "Save" : "Add register"}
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
        <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
          <Field label="Name" required error={errors.name}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                autoFocus
                placeholder="e.g. Counter 1"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label="Code" required hint="On receipts, e.g. C1" error={errors.code}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            )}
          </Field>
        </div>
        <Field label="Shop" error={errors.location_id} hint="Sales take stock from here.">
          {({ id, describedBy }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
            >
              {locations.data?.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-sm">Payments it takes</legend>
          {(Object.keys(TENDER_LABEL) as PosTenderKind[]).map((t) => (
            <label key={t} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={tenders.includes(t)}
                onChange={(e) =>
                  setTenders((ts) => (e.target.checked ? [...ts, t] : ts.filter((x) => x !== t)))
                }
              />
              {TENDER_LABEL[t]}
              {t === "card" && <span className="text-fg-muted">(on your own card machine)</span>}
            </label>
          ))}
          {errors.tenders && <p className="text-xs text-danger">{errors.tenders}</p>}
        </fieldset>
        {walletOn && (
          <div className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
            <p className="text-sm text-fg-muted sm:col-span-2">
              Shown on the register as a QR code and text for the customer to pay to.
            </p>
            {(
              [
                ["account_title", "Account title"],
                ["jazzcash", "JazzCash number"],
                ["easypaisa", "Easypaisa number"],
                ["raast_id", "Raast ID"],
                ["iban", "IBAN"],
              ] as const
            ).map(([k, label]) => (
              <Field key={k} label={label} error={errors[k]}>
                {({ id }) => (
                  <Input
                    id={id}
                    value={wallet[k]}
                    onChange={(e) => setWallet((w) => ({ ...w, [k]: e.target.value }))}
                  />
                )}
              </Field>
            ))}
          </div>
        )}
        <Field
          label="Opening cash float"
          hint="Suggested when a shift opens"
          error={errors.default_float_minor}
        >
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              inputMode="decimal"
              value={float}
              placeholder="0"
              onChange={(e) => setFloat(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Discount without a manager (%)"
          hint="Staff allowed to give discounts can go up to this much of a sale; above it, a manager types their PIN."
        >
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              inputMode="decimal"
              value={maxDiscount}
              onChange={(e) => setMaxDiscount(e.target.value)}
            />
          )}
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={autoPrint}
            onChange={(e) => setAutoPrint(e.target.checked)}
          />
          Print the receipt as soon as a sale is complete
        </label>
        <Field label="Receipt header" hint="e.g. your address and phone number">
          {({ id, describedBy }) => (
            <Textarea
              id={id}
              aria-describedby={describedBy}
              className="min-h-14"
              maxLength={500}
              value={header}
              onChange={(e) => setHeader(e.target.value)}
            />
          )}
        </Field>
        <Field label="Receipt footer" hint="e.g. your returns policy">
          {({ id, describedBy }) => (
            <Textarea
              id={id}
              aria-describedby={describedBy}
              className="min-h-14"
              maxLength={500}
              value={footer}
              onChange={(e) => setFooter(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
