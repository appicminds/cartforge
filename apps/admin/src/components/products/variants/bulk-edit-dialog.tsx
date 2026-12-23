"use client";

import { useEffect, useState } from "react";
import { Button, Dialog, Input, Table, TBody, THead, Td, Th } from "@cartforge/ui";
import { MoneyInput } from "./cells";
import type { RowField, VariantDraftState, VariantRow } from "./draft";

export type BulkField = Extract<
  RowField,
  "price" | "compare" | "cost" | "sku" | "barcode" | "available"
>;

export const BULK_LABEL: Record<BulkField, string> = {
  price: "Price",
  compare: "Compare-at price",
  cost: "Cost per item",
  sku: "SKU",
  barcode: "Barcode",
  available: "Available",
};

/**
 * One field for the selected variants, Shopify's bulk editor: type once in
 * "Apply to all" or row by row. Saved with the product's Save.
 */
export function BulkEditDialog({
  field,
  rows,
  draft,
  currency,
  onClose,
}: {
  field: BulkField | null;
  rows: VariantRow[];
  draft: VariantDraftState;
  currency: string;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [all, setAll] = useState("");
  const shown = field === "available" ? rows.filter((r) => r.fields.tracking) : rows;
  useEffect(() => {
    if (!field) return;
    setAll("");
    setValues(Object.fromEntries(rows.map((r) => [r.key, r.fields[field] as string])));
  }, [field, rows]);

  const money = field === "price" || field === "compare" || field === "cost";
  const cell = (id: string, label: string, value: string, onValue: (v: string) => void) =>
    money ? (
      <MoneyInput id={id} aria-label={label} currency={currency} value={value} onValue={onValue} />
    ) : (
      <Input
        id={id}
        aria-label={label}
        value={value}
        inputMode={field === "available" ? "numeric" : undefined}
        maxLength={100}
        onChange={(e) => onValue(e.target.value)}
      />
    );

  return (
    <Dialog
      open={Boolean(field)}
      onClose={onClose}
      title={field ? `Edit ${BULK_LABEL[field].toLowerCase()}` : "Edit variants"}
      description={`${shown.length} variant${shown.length === 1 ? "" : "s"}`}
      className="w-[min(34rem,calc(100vw-2rem))]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (field)
                for (const r of shown)
                  if (values[r.key] !== r.fields[field])
                    draft.editRow([r.key], { [field]: values[r.key] ?? "" });
              onClose();
            }}
          >
            Done
          </Button>
        </>
      }
    >
      {field && (
        <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto">
          <div className="flex items-end gap-2">
            <div className="flex-1">
              {cell("bulk-all", `Apply ${BULK_LABEL[field]} to all`, all, setAll)}
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setValues((v) => ({
                  ...v,
                  ...Object.fromEntries(shown.map((r) => [r.key, all])),
                }))
              }
            >
              Apply to all
            </Button>
          </div>
          <Table>
            <caption className="sr-only">{BULK_LABEL[field]} by variant</caption>
            <THead>
              <tr>
                <Th>Variant</Th>
                <Th className="w-48">{BULK_LABEL[field]}</Th>
              </tr>
            </THead>
            <TBody>
              {shown.map((r) => (
                <tr key={r.key} className="border-t border-border">
                  <Td className="font-medium">{r.title}</Td>
                  <Td>
                    {cell(
                      `bulk-${r.key}`,
                      `${BULK_LABEL[field]} for ${r.title}`,
                      values[r.key] ?? "",
                      (v) => setValues((s) => ({ ...s, [r.key]: v })),
                    )}
                  </Td>
                </tr>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </Dialog>
  );
}
