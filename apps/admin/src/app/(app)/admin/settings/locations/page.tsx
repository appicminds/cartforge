"use client";

import { useEffect, useState } from "react";
import { MapPin, MoreHorizontal, Plus } from "lucide-react";
import { PERMISSIONS, type LocationView } from "@cartforge/types";
import { MAX_LOCATIONS, type LocationUpdate } from "@cartforge/validation";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Menu,
  PageHeader,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { CountrySelect, COUNTRY_OPTIONS } from "@/components/products/variants/cells";
import { ApiError } from "@/lib/api-client";
import { useCreateLocation, useLocations, useUpdateLocation } from "@/lib/inventory";
import { useSession } from "@/lib/session";

const countryName = (code: string | null) =>
  code ? (COUNTRY_OPTIONS.find((c) => c.code === code)?.name ?? code) : null;

function address(l: LocationView): string {
  return [l.address1, l.city, countryName(l.country_code)].filter(Boolean).join(", ");
}

export default function LocationsPage() {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.STORE_SETTINGS_WRITE);
  const locations = useLocations();
  const update = useUpdateLocation();
  const toast = useToast();
  /** The location being edited; "new" while adding one. */
  const [editing, setEditing] = useState<LocationView | "new" | null>(null);
  const [archiving, setArchiving] = useState<LocationView | null>(null);

  const run = (l: LocationView, body: Partial<LocationUpdate>, ok: string) =>
    update.mutate(
      { id: l.id, body },
      {
        onSuccess: () => toast.success(ok),
        onError: (err) => toast.error(err.message),
      },
    );

  const active = locations.data?.filter((l) => l.status === "active") ?? [];
  const atLimit = (locations.data?.length ?? 0) >= MAX_LOCATIONS;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Locations"
        description="Places you keep stock, like a warehouse or a shop. Online orders take stock from your main location first, then the others that fulfil online orders."
        primaryAction={
          canEdit && (
            <Button
              onClick={() => setEditing("new")}
              disabled={atLimit}
              title={atLimit ? `You can have up to ${MAX_LOCATIONS} locations.` : undefined}
            >
              <Plus aria-hidden /> Add location
            </Button>
          )
        }
      />
      {!canEdit && (
        <Alert tone="info" title="View only">
          Your role can see locations but not change them.
        </Alert>
      )}

      <Card>
        <CardHeader
          title="Your locations"
          description={
            locations.data
              ? `${active.length} active location${active.length === 1 ? "" : "s"}`
              : undefined
          }
        />
        <CardBody>
          {locations.isError ? (
            <Alert tone="danger" title="Couldn't load locations">
              {locations.error.message}
            </Alert>
          ) : !locations.data ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <ul className="divide-y divide-border" aria-label="Locations">
              {locations.data.map((l) => {
                const archived = l.status === "archived";
                const items = [
                  { label: "Edit", onSelect: () => setEditing(l) },
                  ...(!archived && !l.is_default
                    ? [
                        {
                          label: "Make main location",
                          onSelect: () =>
                            run(l, { is_default: true }, `${l.name} is now your main location`),
                        },
                      ]
                    : []),
                  ...(archived
                    ? [
                        {
                          label: "Reactivate",
                          onSelect: () => run(l, { status: "active" }, `${l.name} reactivated`),
                        },
                      ]
                    : l.is_default
                      ? []
                      : [
                          {
                            label: "Deactivate",
                            destructive: true,
                            onSelect: () => setArchiving(l),
                          },
                        ]),
                ];
                return (
                  <li
                    key={l.id}
                    className="flex items-start gap-3 py-4 first:pt-0 last:pb-0"
                    aria-label={l.name}
                  >
                    <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-muted" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{l.name}</span>
                        {l.is_default && <Badge tone="info">Main</Badge>}
                        {archived && <Badge>Inactive</Badge>}
                        {!archived && !l.fulfills_online_orders && (
                          <Badge tone="warning">Doesn&apos;t fulfil online orders</Badge>
                        )}
                      </div>
                      {address(l) && <p className="mt-0.5 text-sm text-fg-muted">{address(l)}</p>}
                      <p className="mt-0.5 text-xs text-fg-subtle">
                        {l.on_hand.toLocaleString()} unit{l.on_hand === 1 ? "" : "s"} on hand
                      </p>
                    </div>
                    {canEdit && (
                      <Menu
                        label={`Actions for ${l.name}`}
                        trigger={<MoreHorizontal aria-hidden className="size-4" />}
                        items={items}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>

      <LocationDialog
        location={editing}
        onClose={() => setEditing(null)}
        canTurnOffOnline={
          // At least one active location has to fulfil online orders.
          editing !== null &&
          active.filter(
            (l) => l.fulfills_online_orders && (editing === "new" || l.id !== editing.id),
          ).length > 0
        }
      />

      <ConfirmDialog
        open={archiving !== null}
        onClose={() => setArchiving(null)}
        title={`Deactivate ${archiving?.name ?? "location"}?`}
        description="Stock can't be kept or sold here while it's inactive. Move or remove its stock first."
        confirmLabel="Deactivate"
        destructive
        onConfirm={() => {
          if (archiving) run(archiving, { status: "archived" }, `${archiving.name} deactivated`);
          setArchiving(null);
        }}
      />
    </div>
  );
}

function LocationDialog({
  location,
  onClose,
  canTurnOffOnline,
}: {
  location: LocationView | "new" | null;
  onClose: () => void;
  canTurnOffOnline: boolean;
}) {
  const create = useCreateLocation();
  const update = useUpdateLocation();
  const toast = useToast();
  const isNew = location === "new";
  const [name, setName] = useState("");
  const [address1, setAddress1] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [online, setOnline] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const l = location && location !== "new" ? location : null;
    setName(l?.name ?? "");
    setAddress1(l?.address1 ?? "");
    setCity(l?.city ?? "");
    setCountry(l?.country_code ?? "");
    setOnline(l?.fulfills_online_orders ?? true);
    setErrors({});
    setFormError(null);
  }, [location]);

  const pending = create.isPending || update.isPending;
  const submit = async () => {
    if (!name.trim()) {
      setErrors({ name: "Name is required" });
      return;
    }
    const body = {
      name: name.trim(),
      address1: address1.trim() || null,
      city: city.trim() || null,
      country_code: country || null,
      fulfills_online_orders: online,
    };
    try {
      if (isNew) await create.mutateAsync(body);
      else if (location) await update.mutateAsync({ id: location.id, body });
      toast.success(isNew ? "Location added" : "Location saved");
      onClose();
    } catch (error) {
      if (!(error instanceof ApiError)) {
        setFormError("Something went wrong. Please try again.");
        return;
      }
      const next: Record<string, string> = {};
      for (const f of error.fields) next[f.path] = f.message;
      setErrors(next);
      if (!error.fields.length) setFormError(error.message);
    }
  };

  return (
    <Dialog
      open={location !== null}
      onClose={onClose}
      title={isNew ? "Add location" : "Edit location"}
      className="w-[min(32rem,calc(100vw-2rem))]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={pending}>
            {isNew ? "Add location" : "Save"}
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {formError && <Alert tone="danger" title={formError} />}
        <Field label="Name" required error={errors.name}>
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              value={name}
              maxLength={120}
              invalid={Boolean(errors.name)}
              placeholder="Warehouse"
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          )}
        </Field>
        <Field label="Address" error={errors.address1}>
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              value={address1}
              maxLength={255}
              onChange={(e) => setAddress1(e.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="City" error={errors.city}>
            {({ id, describedBy }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={city}
                maxLength={255}
                onChange={(e) => setCity(e.target.value)}
              />
            )}
          </Field>
          <Field label="Country" error={errors.country_code}>
            {({ id, describedBy }) => (
              <CountrySelect
                id={id}
                aria-describedby={describedBy}
                value={country}
                onValue={setCountry}
              />
            )}
          </Field>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-primary"
            checked={online}
            disabled={online && !canTurnOffOnline}
            onChange={(e) => setOnline(e.target.checked)}
          />
          <span>
            Fulfil online orders from this location
            <span className="block text-xs text-fg-muted">
              {online && !canTurnOffOnline
                ? "At least one active location has to fulfil online orders."
                : "Its stock counts towards what customers can buy online."}
            </span>
          </span>
        </label>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
