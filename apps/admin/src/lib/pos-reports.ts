"use client";

import { useQuery } from "@tanstack/react-query";
import type {
  DetailResponse,
  PosChannelReport,
  PosLocationStock,
  PosReorderRow,
  PosReportGroup,
  PosSalesReport,
  PosShiftRow,
  PosTaxReport,
} from "@cartforge/types";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

/** Point of Sale reports (POS-3). Dates are the store's calendar days, both ends included. */

export interface ReportFilters {
  from: string;
  to: string;
  location_id?: string;
  register_id?: string;
  staff_id?: string;
}

const useStoreId = () => useSession().store?.store_id;

function query(f: ReportFilters, extra: Record<string, string | undefined> = {}) {
  const q: Record<string, string> = { from: f.from, to: f.to };
  for (const [k, v] of Object.entries({ ...f, ...extra })) if (v) q[k] = v;
  return q;
}

function useReport<T>(path: string, q: Record<string, string>, enabled = true) {
  const storeId = useStoreId();
  return useQuery<T, Error, T>({
    queryKey: storeKey(storeId, "pos", "reports", path, q),
    enabled: Boolean(storeId) && enabled,
    placeholderData: (prev) => prev,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<T>>(`/pos/reports/${path}`, { storeId, signal, query: q }).then(
        (r) => r.data,
      ),
  });
}

export function useSalesReport(
  f: ReportFilters,
  group: PosReportGroup,
  split?: "location" | "register" | "staff",
  enabled = true,
) {
  return useReport<PosSalesReport>("sales", query(f, { group, split }), enabled);
}

export function useShiftReport(f: ReportFilters, enabled = true) {
  return useReport<PosShiftRow[]>("shifts", query(f), enabled);
}

export function useChannelReport(f: ReportFilters, enabled = true) {
  return useReport<PosChannelReport>("channels", { from: f.from, to: f.to }, enabled);
}

export function useTaxReport(f: ReportFilters, enabled = true) {
  return useReport<PosTaxReport>(
    "tax",
    query({ from: f.from, to: f.to, location_id: f.location_id }),
    enabled,
  );
}

export function useStockByLocation() {
  return useReport<PosLocationStock[]>("stock", {});
}

export function useReorderList(locationId: string | undefined) {
  return useReport<PosReorderRow[]>(
    "reorder",
    { location_id: locationId ?? "" },
    Boolean(locationId),
  );
}

/** "YYYY-MM-DD" of today in a time zone. */
export function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Saves rows as a CSV file (opens in Excel and Google Sheets). */
export function downloadCsv(name: string, header: string[], rows: (string | number | null)[][]) {
  const cell = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([`\uFEFF${text}\r\n`], { type: "text/csv" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
