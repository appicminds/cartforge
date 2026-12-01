"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Archive,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Store,
} from "lucide-react";
import { PERMISSIONS, type InventoryLocationSummary, type LocationKind } from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Menu,
  PageHeader,
  Select,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import {
  LOCATION_KIND_LABEL,
  useCreateLocation,
  useLocationAction,
  useLocations,
  useUpdateLocation,
} from "@/lib/locations";
import { useSession } from "@/lib/session";

type Pending = { location: InventoryLocationSummary; action: "archive" | "make-default" };

const place = (l: InventoryLocationSummary) =>
  [l.address?.line1, l.address?.city, l.address?.country].filter(Boolean).join(", ");

/**
 * Settings → Locations (POS-0, docs/POS.md): the shops and warehouses that hold stock.
 * Online orders take stock from the default location; shops will sell at the counter.
 */
export default function LocationsPage() {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.LOCATIONS_WRITE);
  const [showArchived, setShowArchived] = useState(false);
  const locations = useLocations(showArchived);
  const action = useLocationAction();
  const toast = useToast();
  const [editing, setEditing] = useState<InventoryLocationSummary | "new" | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  const run = async (location: InventoryLocationSummary, kind: Pending["action"] | "restore") => {
    try {
      await action.mutateAsync({ id: location.id, action: kind });
      toast.success(
        kind === "archive"
          ? `${location.name} archived`
          : kind === "restore"
            ? `${location.name} restored`
            : `Online orders now take stock from ${location.name}`,
      );
      setPending(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Something went wrong.");
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Locations"
        description="Shops and warehouses that hold your stock. Online orders take stock from the default location."
        primaryAction={
          canEdit ? (
            <Button onClick={() => setEditing("new")}>
              <Plus aria-hidden /> Add location
            </Button>
          ) : undefined
        }
      />
      {!canEdit && (
        <Alert tone="info" title="View only">
          Your role can see locations but not change them.
        </Alert>
      )}
      <Card>
        {locations.isError ? (
          <div className="p-4">
            <Alert tone="danger" title="Couldn't load locations">
              {locations.error.message}
            </Alert>
          </div>
        ) : !locations.data ? (
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : (
          <ul className="divide-y divide-border" aria-label="Locations">
            {locations.data.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-sunken text-fg-muted">
                  {l.kind === "shop" ? (
                    <Store aria-hidden className="size-4" />
                  ) : (
                    <MapPin aria-hidden className="size-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {l.name}
                    {l.code && <span className="text-xs text-fg-muted">{l.code}</span>}
                    {l.is_default && <Badge tone="primary">Default</Badge>}
                    {l.status === "archived" && <Badge>Archived</Badge>}
                  </p>
                  <p className="truncate text-sm text-fg-muted">
                    {LOCATION_KIND_LABEL[l.kind]}
                    {place(l) && <> · {place(l)}</>}
                  </p>
                </div>
                <Link
                  href={`/admin/inventory?location=${l.id}`}
                  className="text-sm tabular-nums text-fg-muted hover:underline"
                >
                  {l.units_on_hand.toLocaleString()} units
                </Link>
                {canEdit && (
                  <Menu
                    label={`Actions for ${l.name}`}
                    trigger={<MoreHorizontal aria-hidden className="size-4" />}
                    items={
                      l.status === "archived"
                        ? [
                            {
                              label: "Restore",
                              icon: <RotateCcw aria-hidden />,
                              onSelect: () => void run(l, "restore"),
                            },
                          ]
                        : [
                            {
                              label: "Edit",
                              icon: <Pencil aria-hidden />,
                              onSelect: () => setEditing(l),
                            },
                            ...(l.is_default
                              ? []
                              : [
                                  {
                                    label: "Make default",
                                    icon: <Star aria-hidden />,
                                    onSelect: () =>
                                      setPending({ location: l, action: "make-default" }),
                                  },
                                  {
                                    label: "Archive",
                                    icon: <Archive aria-hidden />,
                                    destructive: true,
                                    onSelect: () => setPending({ location: l, action: "archive" }),
                                  },
                                ]),
                          ]
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <div>
        <Button variant="ghost" size="sm" onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? "Hide archived locations" : "Show archived locations"}
        </Button>
      </div>

      <LocationDialog
        target={editing}
        onClose={() => setEditing(null)}
        onSaved={(l, created) => {
          toast.success(created ? `${l.name} added` : `${l.name} saved`);
          setEditing(null);
        }}
      />
      <ConfirmDialog
        open={Boolean(pending)}
        title={
          pending?.action === "archive"
            ? `Archive ${pending.location.name}?`
            : `Make ${pending?.location.name} the default?`
        }
        description={
          pending?.action === "archive"
            ? "It disappears from stock lists and can't receive transfers. Its history is kept, and you can restore it later. A location must be empty before it can be archived."
            : "Online orders will take stock from this location from now on. Orders already placed are not affected."
        }
        confirmLabel={pending?.action === "archive" ? "Archive" : "Make default"}
        destructive={pending?.action === "archive"}
        pending={action.isPending}
        onConfirm={() => pending && void run(pending.location, pending.action)}
        onClose={() => setPending(null)}
      />
    </div>
  );
}

function LocationDialog({
  target,
  onClose,
  onSaved,
}: {
  target: InventoryLocationSummary | "new" | null;
  onClose: () => void;
  onSaved: (l: InventoryLocationSummary, created: boolean) => void;
}) {
  const create = useCreateLocation();
  const update = useUpdateLocation();
  const busy = create.isPending || update.isPending;
  const existing = target && target !== "new" ? target : null;
  const [name, setName] = useState("");
  const [kind, setKind] = useState<LocationKind>("shop");
  const [code, setCode] = useState("");
  const [line1, setLine1] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [phone, setPhone] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setName(existing?.name ?? "");
    setKind(existing?.kind ?? "shop");
    setCode(existing?.code ?? "");
    setLine1(existing?.address?.line1 ?? "");
    setCity(existing?.address?.city ?? "");
    setCountry(existing?.address?.country ?? "");
    setPhone(existing?.address?.phone ?? "");
    setErrors({});
    setError(null);
  }, [target, existing]);

  const submit = async () => {
    if (!name.trim()) {
      setErrors({ name: "Give the location a name" });
      return;
    }
    const address = {
      line1: line1.trim() || undefined,
      city: city.trim() || undefined,
      country: country.trim() || undefined,
      phone: phone.trim() || undefined,
    };
    const hasAddress = Object.values(address).some(Boolean);
    setErrors({});
    setError(null);
    try {
      const saved = existing
        ? await update.mutateAsync({
            id: existing.id,
            body: {
              name: name.trim(),
              kind,
              code: code.trim() || null,
              address: hasAddress ? address : null,
            },
          })
        : await create.mutateAsync({
            name: name.trim(),
            kind,
            code: code.trim() || undefined,
            ...(hasAddress && { address }),
          });
      onSaved(saved, !existing);
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) {
        setErrors(
          Object.fromEntries(err.fields.map((f) => [f.path.replace(/^address\./, ""), f.message])),
        );
      } else {
        setError(err instanceof ApiError ? err.message : "Couldn't save the location.");
      }
    }
  };

  return (
    <Dialog
      open={Boolean(target)}
      onClose={() => !busy && onClose()}
      title={existing ? `Edit ${existing.name}` : "Add location"}
      description="A shop sells at the counter with ShopsYard POS; a warehouse only holds stock."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={busy}>
            {existing ? "Save" : "Add location"}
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
        <Field label="Name" required error={errors.name}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              autoFocus
              maxLength={120}
              value={name}
              placeholder="e.g. Gulberg shop"
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            {({ id }) => (
              <Select
                id={id}
                value={kind}
                onChange={(e) => setKind(e.target.value as LocationKind)}
              >
                <option value="shop">Shop</option>
                <option value="warehouse">Warehouse</option>
              </Select>
            )}
          </Field>
          <Field label="Short code" hint="Optional, e.g. GUL" error={errors.code}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                maxLength={12}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            )}
          </Field>
        </div>
        <Field label="Address" error={errors.line1}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              value={line1}
              maxLength={200}
              onChange={(e) => setLine1(e.target.value)}
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="City" error={errors.city}>
            {({ id }) => (
              <Input
                id={id}
                value={city}
                maxLength={100}
                onChange={(e) => setCity(e.target.value)}
              />
            )}
          </Field>
          <Field label="Country code" hint="Two letters, e.g. PK" error={errors.country}>
            {({ id, describedBy }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={country}
                maxLength={2}
                onChange={(e) => setCountry(e.target.value.toUpperCase())}
              />
            )}
          </Field>
        </div>
        <Field label="Phone" error={errors.phone}>
          {({ id }) => (
            <Input
              id={id}
              type="tel"
              value={phone}
              maxLength={30}
              onChange={(e) => setPhone(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
