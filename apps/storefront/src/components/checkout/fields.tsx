"use client";

import { useMemo, useState } from "react";
import { NO_POSTAL_CODE } from "@cartforge/checkout-engine/countries";
import { REGIONS, regionKey } from "@cartforge/checkout-engine/regions";
import { ADDRESS_FORMATS as FORMATS } from "@/lib/address-formats";
import { AREA_SUGGESTIONS } from "@/lib/area-suggestions";
import type { CommerceAddress } from "@/lib/commerce-types";
import { DIAL_CODES, DIAL_OPTIONS, splitPhone } from "@/lib/dial-codes";

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-sm text-error">
      {message}
    </p>
  );
}

/** "*" after a required field's label; "(optional)" after the rest. */
function Marker({ required }: { required: boolean }) {
  // The star comes from CSS, so it isn't part of the label's text; `required` says it.
  return required ? (
    <span aria-hidden className="sf-required" />
  ) : (
    <span className="text-muted"> (optional)</span>
  );
}

export function Field({
  name,
  label,
  errors,
  defaultValue,
  type = "text",
  autoComplete,
  required = false,
  className = "",
  inputMode,
  placeholder,
  list,
}: {
  name: string;
  label: string;
  errors?: Record<string, string>;
  defaultValue?: string | null;
  type?: string;
  autoComplete?: string;
  required?: boolean;
  className?: string;
  inputMode?: "email" | "tel" | "text" | "numeric";
  placeholder?: string;
  /** Id of a <datalist> of suggestions. */
  list?: string;
}) {
  const err = errors?.[name];
  const id = `f-${name.replace(/\W/g, "-")}`;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm">
        {label}
        <Marker required={required} />
      </label>
      <input
        id={id}
        name={name}
        type={type}
        defaultValue={defaultValue ?? ""}
        autoComplete={autoComplete}
        inputMode={inputMode}
        placeholder={placeholder}
        list={list}
        required={required}
        aria-invalid={err ? true : undefined}
        aria-describedby={err ? `${id}-err` : undefined}
        className={`sf-field w-full ${err ? "border-error" : ""}`}
      />
      <FieldError id={`${id}-err`} message={err} />
    </div>
  );
}

/** A province/state list for countries where shipping and tax often differ by region. */
function RegionSelect({
  id,
  name,
  label,
  regions,
  value,
  autoComplete,
  error,
  onPick,
}: {
  id: string;
  name: string;
  label: string;
  regions: { code: string; name: string }[];
  value: string;
  autoComplete: string;
  error?: string;
  onPick?: (name: string) => void;
}) {
  const known = regions.some((r) => r.code === value);
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm">
        {label}
        <Marker required />
      </label>
      <select
        id={id}
        name={name}
        defaultValue={known ? regions.find((r) => r.code === value)!.name : ""}
        onChange={(e) => onPick?.(e.target.value)}
        autoComplete={autoComplete}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        className={`sf-field sf-select w-full ${error ? "border-error" : ""}`}
      >
        <option value="" disabled>
          Choose…
        </option>
        {regions.map((r) => (
          <option key={r.code} value={r.name}>
            {r.name}
          </option>
        ))}
      </select>
      <FieldError id={`${id}-err`} message={error} />
    </div>
  );
}

const REGION_REQUIRED = new Set(["US", "CA", "AU", "BR", "MX", "IN", "AR", "CN", "JP", "MY"]);

/** First and last name of an address, shown apart from it ("How can we reach you?"). */
export function NameFields({
  prefix,
  value,
  errors,
}: {
  prefix: "shipping_address" | "billing_address";
  value: CommerceAddress | null;
  errors?: Record<string, string>;
}) {
  const ac = prefix === "shipping_address" ? "shipping" : "billing";
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field
        name={`${prefix}.first_name`}
        label="First name"
        defaultValue={value?.first_name}
        autoComplete={`${ac} given-name`}
        errors={errors}
        required
      />
      <Field
        name={`${prefix}.last_name`}
        label="Last name"
        defaultValue={value?.last_name}
        autoComplete={`${ac} family-name`}
        errors={errors}
        required
      />
    </div>
  );
}

/** Address block; field names are `${prefix}.field` to match the API's error paths. */
export function AddressFields({
  prefix,
  value,
  countries,
  errors,
  locale,
  withPhone = false,
  phoneRequired = false,
  names = true,
  checkout = false,
  startCountry,
}: {
  prefix: "shipping_address" | "billing_address";
  value: CommerceAddress | null;
  /** null = any country. */
  countries: string[] | null;
  errors?: Record<string, string>;
  locale?: string;
  withPhone?: boolean;
  phoneRequired?: boolean;
  /** Off when the names are asked for elsewhere on the page (NameFields). */
  names?: boolean;
  /** Checkout's shorter form: no company, and no country list when there's only one. */
  checkout?: boolean;
  /** The country to start on when the address has none. */
  startCountry?: string;
}) {
  const options = useMemo(() => {
    const names = new Intl.DisplayNames([locale ?? "en"], { type: "region" });
    const codes = countries ?? ALL_COUNTRIES;
    return codes
      .map((c) => ({ code: c, name: names.of(c) ?? c }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [countries, locale]);
  const [country, setCountry] = useState(
    value?.country ??
      (options.length === 1
        ? options[0]!.code
        : (options.find((o) => o.code === startCountry)?.code ??
          options.find((o) => o.code === "US")?.code ??
          "")),
  );
  const savedRegion = value?.country === country ? regionKey(country, value?.region) : "";
  const [regionName, setRegionName] = useState(
    REGIONS[country]?.find((r) => r.code === savedRegion)?.name ?? "",
  );
  const n = (f: string) => `${prefix}.${f}`;
  const ac = prefix === "shipping_address" ? "shipping" : "billing";
  const countryErr = errors?.[n("country")];
  const format = FORMATS[country];
  // The API's messages name the generic fields; say what this country's form calls them.
  if (format && errors) {
    errors = { ...errors };
    if (errors[n("region")]) errors[n("region")] = `Choose a ${format.regionLabel.toLowerCase()}`;
    if (errors[n("city")]) errors[n("city")] = `Enter your ${format.cityLabel.toLowerCase()}`;
  }
  const areas = AREA_SUGGESTIONS[country]?.[regionName];
  const areaList = `${prefix}-areas`;
  const oneCountry = checkout && options.length === 1 && options[0]!.code === country;

  const region = REGIONS[country] ? (
    <RegionSelect
      key={country}
      id={`f-${prefix}-region`}
      name={n("region")}
      label={format?.regionLabel ?? "State / province"}
      regions={REGIONS[country]!}
      value={savedRegion}
      autoComplete={`${ac} address-level1`}
      error={errors?.[n("region")]}
      onPick={setRegionName}
    />
  ) : (
    <Field
      name={n("region")}
      label="State / province"
      defaultValue={value?.region}
      autoComplete={`${ac} address-level1`}
      errors={errors}
      required={REGION_REQUIRED.has(country)}
    />
  );
  const city = (
    <Field
      name={n("city")}
      label={format?.cityLabel ?? "City"}
      placeholder={format?.cityPlaceholder}
      list={areas ? areaList : undefined}
      defaultValue={value?.city}
      autoComplete={`${ac} address-level2`}
      errors={errors}
      required
    />
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {oneCountry ? (
        <input type="hidden" name={n("country")} value={country} />
      ) : (
        <div className="sm:col-span-2">
          <label htmlFor={`f-${prefix}-country`} className="mb-1 block text-sm">
            Country / region
            <Marker required />
          </label>
          <select
            id={`f-${prefix}-country`}
            name={n("country")}
            value={country}
            onChange={(e) => {
              setCountry(e.target.value);
              setRegionName("");
            }}
            autoComplete={`${ac} country`}
            required
            aria-invalid={countryErr ? true : undefined}
            aria-describedby={countryErr ? `f-${prefix}-country-err` : undefined}
            className={`sf-field sf-select w-full ${countryErr ? "border-error" : ""}`}
          >
            <option value="" disabled>
              Choose…
            </option>
            {options.map((o) => (
              <option key={o.code} value={o.code}>
                {o.name}
              </option>
            ))}
          </select>
          <FieldError id={`f-${prefix}-country-err`} message={countryErr} />
        </div>
      )}
      {names && (
        <>
          <Field
            name={n("first_name")}
            label="First name"
            defaultValue={value?.first_name}
            autoComplete={`${ac} given-name`}
            errors={errors}
            required={checkout}
          />
          <Field
            name={n("last_name")}
            label="Last name"
            defaultValue={value?.last_name}
            autoComplete={`${ac} family-name`}
            errors={errors}
            required
          />
        </>
      )}
      {!checkout && (
        <Field
          name={n("company")}
          label="Company"
          defaultValue={value?.company}
          autoComplete={`${ac} organization`}
          errors={errors}
          className="sm:col-span-2"
        />
      )}
      {format && region}
      {format && city}
      <Field
        name={n("address1")}
        label={format?.address1 ?? "Address"}
        placeholder={format ? "e.g. Building name, street" : undefined}
        defaultValue={value?.address1}
        autoComplete={`${ac} address-line1`}
        errors={errors}
        required
        className="sm:col-span-2"
      />
      <Field
        name={n("address2")}
        label={format?.address2 ?? "Apartment, suite, etc."}
        placeholder={format ? "e.g. Apartment 210" : undefined}
        defaultValue={value?.address2}
        autoComplete={`${ac} address-line2`}
        errors={errors}
        required={checkout && !!format?.address2Required}
        className="sm:col-span-2"
      />
      {!format && city}
      {!format && region}
      {!NO_POSTAL_CODE.has(country) && (
        <Field
          name={n("postal_code")}
          label="Postal code"
          defaultValue={value?.postal_code}
          autoComplete={`${ac} postal-code`}
          errors={errors}
          required
        />
      )}
      {areas && (
        <datalist id={areaList}>
          {areas.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
      )}
      {withPhone && (
        <Field
          name={n("phone")}
          label="Phone"
          type="tel"
          inputMode="tel"
          defaultValue={value?.phone}
          autoComplete={`${ac} tel`}
          errors={errors}
          required={phoneRequired}
        />
      )}
    </div>
  );
}

/** A phone number with its country code picked from a list ("phone_code" + the field). */
export function PhoneField({
  name,
  label,
  value,
  country,
  errors,
  required,
}: {
  name: string;
  label: string;
  value?: string | null;
  /** Its dialling code is the default. */
  country?: string | null;
  errors?: Record<string, string>;
  required: boolean;
}) {
  const split = splitPhone(value);
  const fallback = country && DIAL_CODES[country] ? `+${DIAL_CODES[country]}` : "+1";
  // Follows the address's country until the shopper picks a code themselves.
  const [picked, setPicked] = useState(split.code);
  const err = errors?.[name];
  const id = `f-${name.replace(/\W/g, "-")}`;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm">
        {label}
        <Marker required={required} />
      </label>
      <div className="flex gap-3">
        <select
          name={`${name}_code`}
          aria-label="Country code"
          value={picked || fallback}
          onChange={(e) => setPicked(e.target.value)}
          autoComplete="tel-country-code"
          className="sf-field sf-select w-28 shrink-0"
        >
          {DIAL_OPTIONS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input
          id={id}
          name={name}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          defaultValue={split.number}
          placeholder={country === "AE" ? "50 123 4567" : undefined}
          required={required}
          aria-invalid={err ? true : undefined}
          aria-describedby={err ? `${id}-err` : undefined}
          className={`sf-field min-w-0 flex-1 ${err ? "border-error" : ""}`}
        />
      </div>
      <FieldError id={`${id}-err`} message={err} />
    </div>
  );
}

export function FormMessage({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-[var(--sf-box-radius)] border border-error p-3 text-sm text-error"
    >
      {message}
    </p>
  );
}

// prettier-ignore
const ALL_COUNTRIES = ["AD","AE","AG","AL","AM","AO","AR","AT","AU","AZ","BA","BB","BD","BE","BG","BH","BN","BO","BR","BS","BW","BY","BZ","CA","CH","CL","CN","CO","CR","CY","CZ","DE","DK","DO","DZ","EC","EE","EG","ES","FI","FJ","FR","GB","GE","GH","GR","GT","HK","HN","HR","HU","ID","IE","IL","IN","IS","IT","JM","JO","JP","KE","KH","KR","KW","KZ","LB","LI","LK","LT","LU","LV","MA","MC","MD","ME","MK","MN","MO","MT","MU","MX","MY","NG","NI","NL","NO","NP","NZ","OM","PA","PE","PH","PK","PL","PR","PT","PY","QA","RO","RS","SA","SE","SG","SI","SK","SN","SV","TH","TN","TR","TT","TW","TZ","UA","UG","US","UY","UZ","VN","ZA","ZM"];
