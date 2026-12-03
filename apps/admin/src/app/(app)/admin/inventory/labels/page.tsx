"use client";

import { useState } from "react";
import { Barcode as BarcodeIcon, Printer, Search, Trash2 } from "lucide-react";
import type { InventoryRow } from "@cartforge/types";
import { formatMoney } from "@cartforge/validation";
import {
  Alert,
  Barcode,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  PageHeader,
  Select,
} from "@cartforge/ui";
import { useInventoryList } from "@/lib/inventory";
import { useStoreSettings } from "@/lib/store";

/** Label stock people actually buy: A4 sheets of stickers, or a roll for a label printer. */
const LAYOUTS = {
  a4_24: { name: "A4 sheet, 24 labels (3 × 8, 70 × 37 mm)", cols: 3, w: 70, h: 37, page: "A4" },
  a4_40: { name: "A4 sheet, 40 labels (4 × 10, 48 × 25 mm)", cols: 4, w: 48, h: 25, page: "A4" },
  roll_50x30: { name: "Label printer roll, 50 × 30 mm", cols: 1, w: 50, h: 30, page: "50mm 30mm" },
  roll_40x25: { name: "Label printer roll, 40 × 25 mm", cols: 1, w: 40, h: 25, page: "40mm 25mm" },
} as const;
type Layout = keyof typeof LAYOUTS;

interface Pick {
  row: InventoryRow;
  copies: number;
}

const codeOf = (r: InventoryRow) => r.barcode || r.sku || null;
const variantName = (r: InventoryRow) =>
  r.variant_title && r.variant_title !== "Default" ? r.variant_title : "";

/**
 * Inventory → Barcode labels (POS-4): price stickers with a scannable Code 128 barcode for
 * the register. Uses the item's barcode, or its SKU when it has none.
 */
export default function LabelsPage() {
  const store = useStoreSettings().data;
  const money = (m: number) => formatMoney(m, store?.currency ?? "USD");
  const [q, setQ] = useState("");
  const [picks, setPicks] = useState<Pick[]>([]);
  const [layout, setLayout] = useState<Layout>("a4_24");
  const [showPrice, setShowPrice] = useState(true);
  const [showName, setShowName] = useState(true);
  const found = useInventoryList({
    q: q.trim() || undefined,
    stock: "all",
    page: 1,
    page_size: 10,
  });
  const L = LAYOUTS[layout];

  const add = (row: InventoryRow) =>
    setPicks((ps) =>
      ps.some((p) => p.row.variant_id === row.variant_id)
        ? ps.map((p) => (p.row.variant_id === row.variant_id ? { ...p, copies: p.copies + 1 } : p))
        : [...ps, { row, copies: Math.max(1, row.inventory_tracking ? row.available : 1) }],
    );
  const labels = picks.flatMap((p) =>
    codeOf(p.row) ? Array.from({ length: Math.min(p.copies, 500) }, () => p.row) : [],
  );
  const missing = picks.filter((p) => !codeOf(p.row));

  return (
    <div className="flex flex-col gap-6">
      <style>{`
        @media print {
          @page { size: ${L.page}; margin: ${L.cols > 1 ? "10mm 5mm" : "0"}; }
          body * { visibility: hidden !important; }
          #label-sheet, #label-sheet * { visibility: visible !important; }
          #label-sheet { position: absolute; inset: 0 auto auto 0; padding: 0 !important; border: 0 !important; background: #fff; }
        }
      `}</style>
      <PageHeader
        title="Barcode labels"
        description="Print price labels with a barcode the register can scan. Items without a barcode use their SKU."
        primaryAction={
          <Button disabled={!labels.length} onClick={() => window.print()}>
            <Printer aria-hidden className="size-4" />
            Print {labels.length} {labels.length === 1 ? "label" : "labels"}
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <div className="flex flex-col gap-4">
          <Card className="p-4">
            <form role="search" className="relative" onSubmit={(e) => e.preventDefault()}>
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
              />
              <Input
                type="search"
                aria-label="Find products"
                placeholder="Find products by name, SKU or barcode"
                className="pl-9"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </form>
            <ul className="mt-3 divide-y divide-border text-sm" aria-label="Products found">
              {(found.data?.data ?? []).map((r) => (
                <li key={r.variant_id} className="flex items-center gap-2 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.product_title}</span>
                    <span className="block truncate text-xs text-fg-muted">
                      {[variantName(r), codeOf(r) ?? "No barcode or SKU"]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Add ${r.product_title}${variantName(r) ? ` ${variantName(r)}` : ""}`}
                    onClick={() => add(r)}
                  >
                    Add
                  </Button>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="flex flex-col gap-3 p-4">
            <Field label="Label size">
              {({ id }) => (
                <Select
                  id={id}
                  value={layout}
                  onChange={(e) => setLayout(e.target.value as Layout)}
                >
                  {Object.entries(LAYOUTS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={showName}
                onChange={(e) => setShowName(e.target.checked)}
              />
              Show the product name
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={showPrice}
                onChange={(e) => setShowPrice(e.target.checked)}
              />
              Show the price
            </label>
          </Card>

          {picks.length > 0 && (
            <Card className="p-4">
              <ul className="divide-y divide-border text-sm" aria-label="Labels to print">
                {picks.map((p, i) => {
                  const title = `${p.row.product_title}${variantName(p.row) ? ` ${variantName(p.row)}` : ""}`;
                  return (
                    <li key={p.row.variant_id} className="flex items-center gap-2 py-2">
                      <span className="min-w-0 flex-1 truncate">{title}</span>
                      <Input
                        aria-label={`Copies, ${title}`}
                        type="number"
                        min={1}
                        max={500}
                        className="w-20 text-right"
                        value={p.copies}
                        onChange={(e) => {
                          const n = Math.min(
                            500,
                            Math.max(1, Math.floor(Number(e.target.value) || 1)),
                          );
                          setPicks((ps) => ps.map((x, j) => (j === i ? { ...x, copies: n } : x)));
                        }}
                      />
                      <IconButton
                        label={`Remove ${title}`}
                        icon={<Trash2 aria-hidden />}
                        onClick={() => setPicks((ps) => ps.filter((_, j) => j !== i))}
                      />
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
          {missing.length > 0 && (
            <Alert tone="warning" title="Some items can't be labelled">
              {missing.map((p) => p.row.product_title).join(", ")}{" "}
              {missing.length === 1 ? "has" : "have"} no barcode or SKU. Add one on the product
              first.
            </Alert>
          )}
        </div>

        <Card className="overflow-auto p-4">
          {labels.length === 0 ? (
            <EmptyState
              icon={<BarcodeIcon />}
              title="No labels yet"
              description="Find products on the left and add them. Each starts with one label per item in stock."
            />
          ) : (
            <div
              id="label-sheet"
              data-testid="label-sheet"
              className="grid justify-start gap-0 bg-white text-black"
              style={{ gridTemplateColumns: `repeat(${L.cols}, ${L.w}mm)` }}
            >
              {labels.map((r, i) => (
                <div
                  key={i}
                  className="flex flex-col items-center justify-center overflow-hidden px-[2mm] text-center leading-tight outline outline-1 outline-dashed outline-neutral-300 print:outline-none"
                  style={{
                    width: `${L.w}mm`,
                    height: `${L.h}mm`,
                    breakInside: "avoid",
                    pageBreakAfter: L.cols === 1 ? "always" : undefined,
                  }}
                  data-testid="label"
                >
                  {showName && (
                    <span className="w-full truncate text-[8pt] font-medium">
                      {r.product_title}
                      {variantName(r) && ` · ${variantName(r)}`}
                    </span>
                  )}
                  <Barcode
                    value={codeOf(r)!}
                    height={30}
                    className="my-[1mm] block h-[40%] w-full"
                  />
                  <span className="text-[7pt]">{codeOf(r)}</span>
                  {showPrice && r.price_minor !== null && (
                    <span className="text-[10pt] font-bold">{money(r.price_minor)}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
