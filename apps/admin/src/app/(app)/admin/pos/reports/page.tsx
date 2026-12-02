"use client";

import { useMemo, useState } from "react";
import { BarChart3, Download } from "lucide-react";
import type { PosReportGroup, PosSalesReport, PosSalesRow } from "@cartforge/types";
import { formatMoney, minorToDecimalString } from "@cartforge/validation";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tabs,
  Tr,
} from "@cartforge/ui";
import { formatDateTime } from "@/lib/format";
import { useLocations } from "@/lib/locations";
import { usePosStaff, useRegisters } from "@/lib/pos";
import {
  addDays,
  downloadCsv,
  todayIn,
  useChannelReport,
  useSalesReport,
  useShiftReport,
  useTaxReport,
  type ReportFilters,
} from "@/lib/pos-reports";
import { useStoreSettings } from "@/lib/store";

type Tab = "sales" | "shifts" | "channels" | "tax";
type Period = "today" | "yesterday" | "7d" | "30d" | "month" | "last_month" | "custom";

const PERIODS: { value: Period; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "custom", label: "Custom dates" },
];

/** What the sales table shows: a grouping, optionally split per day. */
const VIEWS = {
  day_location: { label: "Daily, per shop", group: "day", split: "location" },
  day_staff: { label: "Daily, per cashier", group: "day", split: "staff" },
  day: { label: "Daily totals", group: "day" },
  location: { label: "By shop", group: "location" },
  register: { label: "By register", group: "register" },
  staff: { label: "By cashier", group: "staff" },
  tender: { label: "By payment method", group: "tender" },
  product: { label: "By product", group: "product" },
} as const satisfies Record<
  string,
  { label: string; group: PosReportGroup; split?: "location" | "staff" }
>;
type View = keyof typeof VIEWS;

function rangeFor(period: Period, today: string, custom: { from: string; to: string }) {
  const month = today.slice(0, 8);
  switch (period) {
    case "today":
      return { from: today, to: today };
    case "yesterday":
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "30d":
      return { from: addDays(today, -29), to: today };
    case "month":
      return { from: `${month}01`, to: today };
    case "last_month": {
      const end = addDays(`${month}01`, -1);
      return { from: `${end.slice(0, 8)}01`, to: end };
    }
    case "custom":
      return custom;
  }
}

/**
 * Point of Sale → Reports (docs/POS.md, POS-3): what each shop, register and cashier sold,
 * shift cash differences, online next to in-store, and tax collected.
 */
export default function PosReportsPage() {
  const store = useStoreSettings().data;
  const currency = store?.currency ?? "USD";
  const today = todayIn(store?.timezone ?? "UTC");
  const money = (m: number) => formatMoney(m, currency);
  const [tab, setTab] = useState<Tab>("sales");
  const [period, setPeriod] = useState<Period>("7d");
  const [custom, setCustom] = useState({ from: addDays(today, -6), to: today });
  const [locationId, setLocationId] = useState("");
  const [registerId, setRegisterId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [view, setView] = useState<View>("day_location");

  const locations = useLocations();
  const registers = useRegisters(true);
  const staff = usePosStaff();
  const range = rangeFor(period, today, custom);
  const validRange = Boolean(range.from && range.to && range.from <= range.to);
  const filters: ReportFilters = {
    ...range,
    location_id: locationId || undefined,
    register_id: registerId || undefined,
    staff_id: staffId || undefined,
  };
  const v = VIEWS[view];
  const sales = useSalesReport(
    filters,
    v.group,
    "split" in v ? v.split : undefined,
    validRange && store !== undefined && tab === "sales",
  );
  const shifts = useShiftReport(filters, validRange && tab === "shifts");
  const channels = useChannelReport(filters, validRange && tab === "channels");
  const tax = useTaxReport(filters, validRange && tab === "tax");
  const shopRegisters = (registers.data ?? []).filter(
    (r) => !locationId || r.location.id === locationId,
  );
  const shops = (locations.data ?? []).filter((l) => l.status === "active");
  const fileRange = `${range.from}_${range.to}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reports"
        description={`In-store sales per shop, register and cashier, shift cash, online next to in-store, and tax. Days follow the store's time zone (${store?.timezone ?? "UTC"}).`}
      />

      <Card>
        <form
          className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5"
          aria-label="Report filters"
          onSubmit={(e) => e.preventDefault()}
        >
          <Field label="Period">
            {({ id }) => (
              <Select id={id} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
                {PERIODS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {period === "custom" && (
            <>
              <Field label="From">
                {({ id }) => (
                  <Input
                    id={id}
                    type="date"
                    value={custom.from}
                    max={today}
                    onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
                  />
                )}
              </Field>
              <Field label="To" error={validRange ? undefined : "Ends before it starts"}>
                {({ id, invalid }) => (
                  <Input
                    id={id}
                    type="date"
                    value={custom.to}
                    invalid={invalid}
                    onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
                  />
                )}
              </Field>
            </>
          )}
          <Field label="Shop">
            {({ id }) => (
              <Select
                id={id}
                value={locationId}
                onChange={(e) => {
                  setLocationId(e.target.value);
                  setRegisterId("");
                }}
              >
                <option value="">All shops</option>
                {shops.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {tab !== "channels" && tab !== "tax" && (
            <>
              <Field label="Register">
                {({ id }) => (
                  <Select
                    id={id}
                    value={registerId}
                    onChange={(e) => setRegisterId(e.target.value)}
                  >
                    <option value="">All registers</option>
                    {shopRegisters.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                        {!locationId && ` (${r.location.name})`}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Cashier">
                {({ id }) => (
                  <Select id={id} value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                    <option value="">Everyone</option>
                    {(staff.data ?? []).map((s) => (
                      <option key={s.user_id} value={s.user_id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </>
          )}
        </form>
        <div className="border-t border-border p-2">
          <Tabs<Tab>
            label="Reports"
            controls="report-panel"
            value={tab}
            onChange={setTab}
            items={[
              { value: "sales", label: "Sales" },
              { value: "shifts", label: "Shifts & cash" },
              { value: "channels", label: "Online vs in store" },
              { value: "tax", label: "Tax" },
            ]}
          />
        </div>
      </Card>

      <section
        id="report-panel"
        role="tabpanel"
        aria-label="Report"
        className="flex flex-col gap-4"
      >
        {!validRange ? (
          <Alert tone="warning" title="Check the dates">
            The end date is before the start date.
          </Alert>
        ) : tab === "sales" ? (
          <SalesTab
            report={sales.data}
            error={sales.error?.message}
            view={view}
            onView={setView}
            money={money}
            currency={currency}
            fileRange={fileRange}
          />
        ) : tab === "shifts" ? (
          <Card>
            <ReportToolbar
              title="Shifts"
              onCsv={
                shifts.data?.length
                  ? () =>
                      downloadCsv(
                        `shifts_${fileRange}.csv`,
                        [
                          "Shop",
                          "Register",
                          "Opened",
                          "Closed",
                          "Opened by",
                          "Closed by",
                          "Sales",
                          "Sales total",
                          "Cash sales",
                          "Cash refunds",
                          "Float",
                          "Expected cash",
                          "Counted cash",
                          "Difference",
                          "Note",
                        ],
                        shifts.data.map((s) => [
                          s.location.name,
                          s.register.name,
                          s.opened_at,
                          s.closed_at,
                          s.opened_by,
                          s.closed_by,
                          s.sales_count,
                          minorToDecimalString(s.sales_minor, currency),
                          minorToDecimalString(s.cash_sales_minor, currency),
                          minorToDecimalString(s.cash_refunds_minor, currency),
                          minorToDecimalString(s.opening_float_minor, currency),
                          minorToDecimalString(s.expected_cash_minor, currency),
                          minorToDecimalString(s.counted_cash_minor, currency),
                          minorToDecimalString(s.difference_minor, currency),
                          s.note,
                        ]),
                      )
                  : undefined
              }
            />
            {shifts.error ? (
              <ErrorBox message={shifts.error.message} />
            ) : !shifts.data ? (
              <Skeleton className="m-4 h-24" />
            ) : shifts.data.length === 0 ? (
              <EmptyState
                icon={<BarChart3 />}
                title="No shifts in this period"
                description="Shifts appear here once a register opens one and syncs."
              />
            ) : (
              <div className="overflow-x-auto">
                <Table aria-label="Shifts">
                  <THead>
                    <Tr>
                      <Th>Register</Th>
                      <Th>Shift</Th>
                      <Th className="text-right">Sales</Th>
                      <Th className="text-right">Expected cash</Th>
                      <Th className="text-right">Counted</Th>
                      <Th className="text-right">Difference</Th>
                    </Tr>
                  </THead>
                  <TBody>
                    {shifts.data.map((s) => (
                      <Tr key={s.id}>
                        <Td>
                          <span className="font-medium">{s.register.name}</span>
                          <span className="block text-xs text-fg-muted">{s.location.name}</span>
                        </Td>
                        <Td>
                          {formatDateTime(s.opened_at)}
                          {s.closed_at ? ` – ${formatDateTime(s.closed_at)}` : ""}
                          <span className="block text-xs text-fg-muted">
                            {s.opened_by ?? "Unknown"}
                            {s.closed_by && s.closed_by !== s.opened_by
                              ? `, closed by ${s.closed_by}`
                              : ""}
                          </span>
                        </Td>
                        <Td className="text-right tabular-nums">
                          {money(s.sales_minor)}
                          <span className="block text-xs text-fg-muted">
                            {s.sales_count === 1 ? "1 sale" : `${s.sales_count} sales`}
                          </span>
                        </Td>
                        <Td className="text-right tabular-nums">
                          {s.expected_cash_minor === null ? "—" : money(s.expected_cash_minor)}
                        </Td>
                        <Td className="text-right tabular-nums">
                          {s.counted_cash_minor === null ? "—" : money(s.counted_cash_minor)}
                        </Td>
                        <Td className="text-right tabular-nums">
                          {s.status === "open" ? (
                            <Badge tone="neutral">Open</Badge>
                          ) : s.difference_minor === 0 ? (
                            <Badge tone="success">Balanced</Badge>
                          ) : (
                            <Badge tone={(s.difference_minor ?? 0) < 0 ? "danger" : "warning"}>
                              {(s.difference_minor ?? 0) < 0 ? "Short " : "Over "}
                              {money(Math.abs(s.difference_minor ?? 0))}
                            </Badge>
                          )}
                          {s.note && <span className="block text-xs text-fg-muted">{s.note}</span>}
                        </Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              </div>
            )}
          </Card>
        ) : tab === "channels" ? (
          <Card>
            <ReportToolbar
              title="Online vs in store"
              onCsv={
                channels.data
                  ? () =>
                      downloadCsv(
                        `online-vs-in-store_${fileRange}.csv`,
                        ["Day", "Online orders", "Online", "In-store sales", "In store"],
                        channels.data.rows.map((r) => [
                          r.day,
                          r.online_orders,
                          minorToDecimalString(r.online_minor, currency),
                          r.in_store_orders,
                          minorToDecimalString(r.in_store_minor, currency),
                        ]),
                      )
                  : undefined
              }
            />
            {channels.error ? (
              <ErrorBox message={channels.error.message} />
            ) : !channels.data ? (
              <Skeleton className="m-4 h-24" />
            ) : (
              <div className="overflow-x-auto">
                <Table aria-label="Online vs in store">
                  <THead>
                    <Tr>
                      <Th>Day</Th>
                      <Th className="text-right">Online</Th>
                      <Th className="text-right">In store</Th>
                      <Th className="text-right">In-store share</Th>
                    </Tr>
                  </THead>
                  <TBody>
                    {[...channels.data.rows, { day: "Total", ...channels.data.totals }].map((r) => {
                      const all = r.online_minor + r.in_store_minor;
                      return (
                        <Tr key={r.day} className={r.day === "Total" ? "font-medium" : undefined}>
                          <Td>{r.day}</Td>
                          <Td className="text-right tabular-nums">
                            {money(r.online_minor)}
                            <span className="block text-xs text-fg-muted">
                              {r.online_orders} orders
                            </span>
                          </Td>
                          <Td className="text-right tabular-nums">
                            {money(r.in_store_minor)}
                            <span className="block text-xs text-fg-muted">
                              {r.in_store_orders} sales
                            </span>
                          </Td>
                          <Td className="text-right tabular-nums">
                            {all ? `${Math.round((r.in_store_minor / all) * 100)}%` : "—"}
                          </Td>
                        </Tr>
                      );
                    })}
                  </TBody>
                </Table>
              </div>
            )}
          </Card>
        ) : (
          <Card>
            <ReportToolbar
              title="Tax collected"
              onCsv={
                tax.data?.rows.length
                  ? () =>
                      downloadCsv(
                        `tax_${fileRange}.csv`,
                        [
                          "Tax",
                          "Rate %",
                          "Channel",
                          "Prices include tax",
                          "Orders",
                          "Taxable",
                          "Tax",
                        ],
                        tax.data.rows.map((r) => [
                          r.label,
                          (r.rate_bps / 100).toFixed(2),
                          r.channel === "in_store" ? "In store" : "Online",
                          r.prices_include_tax ? "Yes" : "No",
                          r.orders,
                          minorToDecimalString(r.taxable_minor, currency),
                          minorToDecimalString(r.tax_minor, currency),
                        ]),
                      )
                  : undefined
              }
            />
            {tax.error ? (
              <ErrorBox message={tax.error.message} />
            ) : !tax.data ? (
              <Skeleton className="m-4 h-24" />
            ) : tax.data.rows.length === 0 ? (
              <EmptyState
                icon={<BarChart3 />}
                title="No sales in this period"
                description="Tax collected online and in store appears here."
              />
            ) : (
              <div className="overflow-x-auto">
                <Table aria-label="Tax collected">
                  <THead>
                    <Tr>
                      <Th>Tax</Th>
                      <Th>Channel</Th>
                      <Th className="text-right">Orders</Th>
                      <Th className="text-right">Taxable sales</Th>
                      <Th className="text-right">Tax</Th>
                    </Tr>
                  </THead>
                  <TBody>
                    {tax.data.rows.map((r) => (
                      <Tr key={`${r.label}-${r.rate_bps}-${r.channel}-${r.prices_include_tax}`}>
                        <Td>
                          {r.label} {(r.rate_bps / 100).toLocaleString()}%
                          {r.prices_include_tax && (
                            <span className="block text-xs text-fg-muted">Included in prices</span>
                          )}
                        </Td>
                        <Td>{r.channel === "in_store" ? "In store" : "Online"}</Td>
                        <Td className="text-right tabular-nums">{r.orders}</Td>
                        <Td className="text-right tabular-nums">{money(r.taxable_minor)}</Td>
                        <Td className="text-right tabular-nums">{money(r.tax_minor)}</Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              </div>
            )}
            <p className="border-t border-border px-4 py-3 text-xs text-fg-muted">
              Online orders in other currencies are converted at the rate used when they were
              placed. Refunds aren&apos;t taken off.
            </p>
          </Card>
        )}
      </section>
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div className="p-4">
      <Alert tone="danger" title="Couldn't load the report">
        {message}
      </Alert>
    </div>
  );
}

function ReportToolbar({ title, onCsv }: { title: string; onCsv?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
      <h2 className="flex-1 text-base font-semibold">{title}</h2>
      <Button size="sm" variant="secondary" onClick={onCsv} disabled={!onCsv}>
        <Download aria-hidden className="size-4" />
        Download CSV
      </Button>
    </div>
  );
}

function SalesTab({
  report,
  error,
  view,
  onView,
  money,
  currency,
  fileRange,
}: {
  report: PosSalesReport | undefined;
  error: string | undefined;
  view: View;
  onView: (v: View) => void;
  money: (m: number) => string;
  currency: string;
  fileRange: string;
}) {
  const split = report?.split;
  const pivot = useMemo(() => (report && split ? pivotRows(report.rows) : null), [report, split]);
  const s = report?.summary;
  const tiles = s
    ? [
        { label: "Sales", value: money(s.sales_minor), hint: `${s.orders} sales` },
        { label: "Average sale", value: money(s.average_sale_minor), hint: `${s.items} items` },
        { label: "Returns", value: money(s.refunds_minor), hint: "Given back" },
        { label: "Net", value: money(s.net_minor), hint: "Sales − returns" },
        { label: "Discounts", value: money(s.discount_minor), hint: "Given at the till" },
        { label: "Tax", value: money(s.tax_minor), hint: "Collected" },
      ]
    : [];
  const amount = (m: number) => minorToDecimalString(m, currency);

  const csv = () => {
    if (!report) return;
    const name = `pos-sales_${view}_${fileRange}.csv`;
    if (pivot) {
      downloadCsv(
        name,
        ["Day", ...pivot.columns.map((c) => c.label), "Total"],
        pivot.rows.map((r) => [
          r.day,
          ...pivot.columns.map((c) => amount(r.cells.get(c.key)?.sales_minor ?? 0)),
          amount(r.total),
        ]),
      );
      return;
    }
    downloadCsv(
      name,
      [
        VIEWS[view].label.replace(/^By /, ""),
        ...(view === "product" ? ["SKU"] : []),
        "Sales count",
        "Items",
        "Sales",
        "Discounts",
        "Tax",
        "Returns",
        "Returned items",
        "Net",
      ],
      report.rows.map((r) => [
        r.label,
        ...(view === "product" ? [r.sku ?? ""] : []),
        r.orders,
        r.items,
        amount(r.sales_minor),
        amount(r.discount_minor),
        amount(r.tax_minor),
        amount(r.refunds_minor),
        r.returned_items,
        amount(r.net_minor),
      ]),
    );
  };

  return (
    <>
      {error ? (
        <Alert tone="danger" title="Couldn't load the report">
          {error}
        </Alert>
      ) : (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label="Totals">
          {s
            ? tiles.map((t) => (
                <Card key={t.label} className="p-4">
                  <dt className="text-xs text-fg-muted">{t.label}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">{t.value}</dd>
                  <dd className="text-xs text-fg-subtle">{t.hint}</dd>
                </Card>
              ))
            : Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-20" />)}
        </dl>
      )}
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3">
          <div className="w-56">
            <Field label="Show">
              {({ id }) => (
                <Select id={id} value={view} onChange={(e) => onView(e.target.value as View)}>
                  {Object.entries(VIEWS).map(([k, x]) => (
                    <option key={k} value={k}>
                      {x.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <span className="flex-1" />
          <Button size="sm" variant="secondary" onClick={csv} disabled={!report?.rows.length}>
            <Download aria-hidden className="size-4" />
            Download CSV
          </Button>
        </div>
        {!report ? (
          <Skeleton className="m-4 h-32" />
        ) : report.rows.length === 0 || (pivot && pivot.columns.length === 0) ? (
          <EmptyState
            icon={<BarChart3 />}
            title="No in-store sales in this period"
            description="Sales from your registers appear here once they sync."
          />
        ) : pivot ? (
          <div className="overflow-x-auto">
            <Table aria-label={VIEWS[view].label}>
              <THead>
                <Tr>
                  <Th>Day</Th>
                  {pivot.columns.map((c) => (
                    <Th key={c.key} className="text-right">
                      {c.label}
                    </Th>
                  ))}
                  <Th className="text-right">Total</Th>
                </Tr>
              </THead>
              <TBody>
                {pivot.rows.map((r) => (
                  <Tr key={r.day}>
                    <Td>{r.day}</Td>
                    {pivot.columns.map((c) => {
                      const cell = r.cells.get(c.key);
                      return (
                        <Td key={c.key} className="text-right tabular-nums">
                          {cell ? money(cell.sales_minor) : "—"}
                          {cell && (
                            <span className="block text-xs text-fg-muted">
                              {cell.orders} sales
                              {cell.refunds_minor > 0 && ` · ${money(cell.refunds_minor)} back`}
                            </span>
                          )}
                        </Td>
                      );
                    })}
                    <Td className="text-right font-medium tabular-nums">{money(r.total)}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table aria-label={VIEWS[view].label}>
              <THead>
                <Tr>
                  <Th>
                    {view === "day"
                      ? "Day"
                      : VIEWS[view].label.replace(/^By /, "").replace(/^./, (c) => c.toUpperCase())}
                  </Th>
                  <Th className="text-right">Sales</Th>
                  <Th className="text-right">Items</Th>
                  <Th className="text-right">Discounts</Th>
                  <Th className="text-right">Returns</Th>
                  <Th className="text-right">Net</Th>
                </Tr>
              </THead>
              <TBody>
                {report.rows.map((r) => (
                  <Tr key={r.key}>
                    <Td>
                      <span className="font-medium">{r.label}</span>
                      {r.sku && <span className="block text-xs text-fg-muted">SKU {r.sku}</span>}
                    </Td>
                    <Td className="text-right tabular-nums">
                      {money(r.sales_minor)}
                      <span className="block text-xs text-fg-muted">
                        {r.orders === 1 ? "1 sale" : `${r.orders} sales`}
                      </span>
                    </Td>
                    <Td className="text-right tabular-nums">{r.items}</Td>
                    <Td className="text-right tabular-nums">{money(r.discount_minor)}</Td>
                    <Td className="text-right tabular-nums">
                      {money(r.refunds_minor)}
                      {r.returned_items > 0 && (
                        <span className="block text-xs text-fg-muted">
                          {r.returned_items} items
                        </span>
                      )}
                    </Td>
                    <Td className="text-right font-medium tabular-nums">{money(r.net_minor)}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </div>
        )}
      </Card>
    </>
  );
}

/** Daily rows split by shop or cashier → one row per day, one column per shop or cashier. */
function pivotRows(rows: PosSalesRow[]) {
  const columns = new Map<string, string>();
  const days = new Map<string, { day: string; cells: Map<string, PosSalesRow>; total: number }>();
  for (const r of rows) {
    const key = r.split_key ?? "";
    columns.set(key, r.split_label ?? "—");
    let d = days.get(r.key);
    if (!d) {
      d = { day: r.key, cells: new Map(), total: 0 };
      days.set(r.key, d);
    }
    d.cells.set(key, r);
    d.total += r.sales_minor;
  }
  return {
    columns: [...columns]
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    rows: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
  };
}
