"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PERMISSIONS, type StoreSummary } from "@cartforge/types";
import { COUNTRY_CODES, type StoreSettingsInput } from "@cartforge/validation";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { useSaveStoreSettings, useStoreSettings } from "@/lib/store";
import { useSession } from "@/lib/session";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";
import { EmailSenderCard } from "./email-sender";

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const currencyNames = new Intl.DisplayNames(["en"], { type: "currency" });
const COUNTRIES = [...COUNTRY_CODES]
  .map((c) => ({ code: c, name: regionNames.of(c) ?? c }))
  .sort((a, b) => a.name.localeCompare(b.name));
const TIME_ZONES = (() => {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return ["UTC"];
  }
})();

/** "(GMT+05:00) Asia/Karachi" */
function zoneLabel(tz: string): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName")?.value;
    const offset = part === "GMT" ? "GMT+00:00" : (part ?? "");
    return `(${offset}) ${tz.replaceAll("_", " ")}`;
  } catch {
    return tz;
  }
}

type Draft = {
  name: string;
  contact_email: string;
  phone: string;
  whatsapp: string;
  legal_name: string;
  business_country: string;
  address1: string;
  address2: string;
  city: string;
  region: string;
  postal_code: string;
  country: string;
  timezone: string;
  unit_system: "metric" | "imperial";
  weight_unit: "kg" | "g" | "lb" | "oz";
  order_prefix: string;
  order_suffix: string;
};

const toDraft = (s: StoreSummary): Draft => ({
  name: s.name,
  contact_email: s.contact_email ?? "",
  phone: s.phone ?? "",
  whatsapp: s.whatsapp ? `+${s.whatsapp}` : "",
  legal_name: s.legal_name ?? "",
  business_country: s.business_country ?? "",
  address1: s.address?.address1 ?? "",
  address2: s.address?.address2 ?? "",
  city: s.address?.city ?? "",
  region: s.address?.region ?? "",
  postal_code: s.address?.postal_code ?? "",
  country: s.address?.country ?? s.business_country ?? "",
  timezone: s.timezone,
  unit_system: s.unit_system,
  weight_unit: s.weight_unit,
  order_prefix: s.order_prefix,
  order_suffix: s.order_suffix,
});

/** Settings → General: the store's details, address, defaults and order ID format. */
export default function GeneralSettingsPage() {
  const q = useStoreSettings();
  if (q.isError)
    return (
      <Alert tone="danger" title="Couldn't load settings">
        {q.error.message}
      </Alert>
    );
  if (!q.data) return <Skeleton className="h-96 w-full" />;
  return <GeneralForm key={q.data.id} store={q.data} />;
}

function GeneralForm({ store }: { store: StoreSummary }) {
  const toast = useToast();
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.STORE_SETTINGS_WRITE);
  const save = useSaveStoreSettings();
  const [saved, setSaved] = useState(store);
  const [d, setD] = useState<Draft>(() => toDraft(store));
  useEffect(() => setD(toDraft(saved)), [saved]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const dirty = JSON.stringify(d) !== JSON.stringify(toDraft(saved));
  useUnsavedChangesGuard(dirty);

  const hasAddress = [d.address1, d.address2, d.city, d.region, d.postal_code].some((v) =>
    v.trim(),
  );
  const local: Record<string, string> = {};
  if (!d.name.trim()) local.name = "Enter a store name";
  if (hasAddress) {
    if (!d.address1.trim()) local["address.address1"] = "Enter an address";
    if (!d.city.trim()) local["address.city"] = "Enter a city";
    if (!d.country) local["address.country"] = "Choose a country";
  }
  const server: Record<string, string> = {};
  if (save.error instanceof ApiError)
    for (const f of save.error.fields) server[f.path] ??= f.message;
  const e = { ...server, ...local };

  const example = useMemo(
    () => [1001, 1002, 1003].map((n) => `${d.order_prefix}${n}${d.order_suffix}`).join(", "),
    [d.order_prefix, d.order_suffix],
  );

  const submit = () => {
    if (Object.keys(local).length) {
      toast.error("Check the highlighted fields.");
      return;
    }
    const body: StoreSettingsInput = {
      name: d.name.trim(),
      contact_email: d.contact_email.trim() || null,
      phone: d.phone.trim() || null,
      whatsapp: d.whatsapp.trim() || null,
      legal_name: d.legal_name.trim() || null,
      business_country: d.business_country || null,
      address: hasAddress
        ? {
            address1: d.address1.trim(),
            address2: d.address2.trim() || null,
            city: d.city.trim(),
            region: d.region.trim() || null,
            postal_code: d.postal_code.trim() || null,
            country: d.country,
          }
        : null,
      timezone: d.timezone,
      unit_system: d.unit_system,
      weight_unit: d.weight_unit,
      order_prefix: d.order_prefix,
      order_suffix: d.order_suffix,
    };
    save.mutate(body, {
      onSuccess: (next) => {
        setSaved(next);
        toast.success("Settings saved");
      },
      onError: (err) =>
        toast.error(
          err instanceof ApiError && err.fields.length
            ? "Check the highlighted fields."
            : err.message,
        ),
    });
  };

  const text = (
    k: keyof Draft,
    label: string,
    opts: {
      hint?: string;
      placeholder?: string;
      type?: string;
      err?: string;
      required?: boolean;
    } = {},
  ) => (
    <Field label={label} hint={opts.hint} error={opts.err ?? e[k]} required={opts.required}>
      {({ id, describedBy, invalid }) => (
        <Input
          id={id}
          type={opts.type}
          aria-describedby={describedBy}
          invalid={invalid}
          placeholder={opts.placeholder}
          value={d[k] as string}
          onChange={(ev) => set(k, ev.target.value as never)}
        />
      )}
    </Field>
  );

  const countrySelect = (k: "business_country" | "country", label: string, err?: string) => (
    <Field label={label} error={err}>
      {({ id, invalid }) => (
        <Select id={id} invalid={invalid} value={d[k]} onChange={(ev) => set(k, ev.target.value)}>
          <option value="">Choose a country</option>
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );

  return (
    <div className="flex flex-col gap-6 pb-24">
      <PageHeader title="General" />
      <fieldset disabled={!canEdit || save.isPending} className="flex min-w-0 flex-col gap-6">
        <Card>
          <CardHeader title="Store details" description="How customers see and reach your store." />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              {text("name", "Store name", {
                required: true,
                hint: "Shown in your shop, emails and the browser tab.",
              })}
            </div>
            {text("contact_email", "Store email", {
              type: "email",
              placeholder: "orders@yourstore.com",
              hint: "Order emails come from this address once its domain is verified (Email sender, below); replies come here.",
            })}
            {text("phone", "Phone", { type: "tel", placeholder: "+92 300 1234567" })}
            {text("whatsapp", "WhatsApp", {
              type: "tel",
              placeholder: "+92 300 1234567",
              hint: "With the country code. Used for “Chat with us on WhatsApp” on product pages.",
            })}
          </CardBody>
        </Card>

        <EmailSenderCard canEdit={canEdit} />

        <Card>
          <CardHeader
            title="Business details"
            description="The business behind the store, for invoices and taxes."
          />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            {text("legal_name", "Legal business name", { placeholder: "Your name or company" })}
            {countrySelect("business_country", "Country", e.business_country)}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Store address" description="Where your business is based." />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              {text("address1", "Address", { err: e["address.address1"] })}
            </div>
            <div className="sm:col-span-2">
              {text("address2", "Apartment, suite, etc.", { err: e["address.address2"] })}
            </div>
            {text("city", "City", { err: e["address.city"] })}
            {text("region", "Province / state", { err: e["address.region"] })}
            {text("postal_code", "Postal code", { err: e["address.postal_code"] })}
            {countrySelect("country", "Country", e["address.country"])}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Store defaults" />
          <CardBody className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
              <div className="text-sm">
                <p className="font-medium">Currency</p>
                <p className="text-fg-muted">
                  The currency your prices are set in. To show other currencies to customers, go to{" "}
                  <Link
                    href="/admin/settings/markets"
                    className="text-primary underline underline-offset-2"
                  >
                    Markets
                  </Link>
                  .
                </p>
              </div>
              <span className="rounded-md bg-surface-sunken px-2.5 py-1 text-sm">
                {currencyNames.of(store.currency) ?? store.currency} ({store.currency})
              </span>
            </div>
            <Field
              label="Time zone"
              hint="Sets the time orders and reports are recorded in."
              error={e.timezone}
            >
              {({ id, describedBy, invalid }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  value={d.timezone}
                  onChange={(ev) => set("timezone", ev.target.value)}
                >
                  {!TIME_ZONES.includes(d.timezone) && (
                    <option value={d.timezone}>{zoneLabel(d.timezone)}</option>
                  )}
                  {TIME_ZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {zoneLabel(tz)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Unit system">
                {({ id }) => (
                  <Select
                    id={id}
                    value={d.unit_system}
                    onChange={(ev) => {
                      const v = ev.target.value as Draft["unit_system"];
                      set("unit_system", v);
                      set("weight_unit", v === "metric" ? "kg" : "lb");
                    }}
                  >
                    <option value="metric">Metric system</option>
                    <option value="imperial">Imperial system</option>
                  </Select>
                )}
              </Field>
              <Field label="Default weight unit">
                {({ id }) => (
                  <Select
                    id={id}
                    value={d.weight_unit}
                    onChange={(ev) => set("weight_unit", ev.target.value as Draft["weight_unit"])}
                  >
                    <option value="kg">Kilogram (kg)</option>
                    <option value="g">Gram (g)</option>
                    <option value="lb">Pound (lb)</option>
                    <option value="oz">Ounce (oz)</option>
                  </Select>
                )}
              </Field>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Order ID format"
            description="Shown on the order page, customer pages and order emails. Applies to new orders."
          />
          <CardBody className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {text("order_prefix", "Prefix", { placeholder: "#" })}
              {text("order_suffix", "Suffix", { placeholder: "-PK" })}
            </div>
            <p className="text-sm text-fg-muted" data-testid="order-id-example">
              Your order ID will appear as {example}, …
            </p>
          </CardBody>
        </Card>
      </fieldset>

      {canEdit && dirty && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur lg:pl-[calc(var(--cf-sidebar-width)+1rem)]">
          <div className="mx-auto flex max-w-(--cf-content-max) items-center justify-between gap-3">
            <p className="text-sm text-fg-muted">Unsaved changes</p>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setD(toDraft(saved))}>
                Discard
              </Button>
              <Button onClick={submit} disabled={save.isPending}>
                {save.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
