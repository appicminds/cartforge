"use client";

import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes } from "react";
import { COUNTRY_CODES, currencyExponent } from "@cartforge/validation";
import { Input, Select, cn } from "@cartforge/ui";

export function currencySymbol(currency: string): string {
  return (
    new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    })
      .formatToParts(0)
      .find((p) => p.type === "currency")?.value ?? currency
  );
}

/** A money input with the currency symbol inside it (table cells and dialogs). */
export const MoneyInput = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
    currency: string;
    value: string;
    onValue: (v: string) => void;
    invalid?: boolean;
  }
>(function MoneyInput({ currency, value, onValue, invalid, className, ...rest }, ref) {
  const symbol = currencySymbol(currency);
  const decimals = currencyExponent(currency);
  return (
    <div className="relative">
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-fg-subtle"
      >
        {symbol}
      </span>
      <Input
        ref={ref}
        inputMode={decimals ? "decimal" : "numeric"}
        autoComplete="off"
        placeholder={decimals ? `0.${"0".repeat(decimals)}` : "0"}
        invalid={invalid}
        value={value}
        onChange={(e) => onValue(e.target.value)}
        className={cn("tabular-nums", className)}
        style={{ paddingLeft: `calc(1rem + ${symbol.length}ch)` }}
        {...rest}
      />
    </div>
  );
});

export function CellError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-xs text-danger">
      {message}
    </p>
  );
}

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
/** Countries by name, for country of origin. */
export const COUNTRY_OPTIONS = [...COUNTRY_CODES]
  .map((c) => ({ code: c, name: regionNames.of(c) ?? c }))
  .sort((a, b) => a.name.localeCompare(b.name));

export function CountrySelect({
  value,
  onValue,
  className,
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange"> & {
  value: string;
  onValue: (code: string) => void;
}) {
  return (
    <Select value={value} onChange={(e) => onValue(e.target.value)} className={className} {...rest}>
      <option value="">Not set</option>
      {COUNTRY_OPTIONS.map((c) => (
        <option key={c.code} value={c.code}>
          {c.name}
        </option>
      ))}
    </Select>
  );
}
