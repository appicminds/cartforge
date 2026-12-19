"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  DetailResponse,
  InventoryRow,
  ListResponse,
  LocationView,
  ProductDetail,
  StockAlertView,
  StockMovementSummary,
  StockState,
} from "@cartforge/types";
import type {
  InventoryAdjust,
  LocationCreate,
  LocationUpdate,
  VariantUpdate,
} from "@cartforge/validation";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

export interface InventoryListParams {
  q?: string;
  stock: "all" | "low" | "out";
  /** One location; all added up when omitted. */
  location_id?: string;
  page: number;
  page_size: number;
}

const useStoreId = () => useSession().store?.store_id;

export function useInventoryList(params: InventoryListParams) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "inventory", "list", params),
    enabled: Boolean(storeId),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest<ListResponse<InventoryRow>>("/inventory", {
        storeId,
        signal,
        query: { ...params },
      }),
  });
}

export function useMovements(variantId: string | null) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "inventory", "movements", variantId),
    enabled: Boolean(storeId && variantId),
    queryFn: ({ signal }) =>
      apiRequest<ListResponse<StockMovementSummary>>("/inventory/movements", {
        storeId,
        signal,
        query: { variant_id: variantId!, page_size: 50 },
      }),
  });
}

/** After stock/variant changes, refresh everything that shows stock or variants. */
function useRefresh() {
  const qc = useQueryClient();
  const storeId = useStoreId();
  return (product?: ProductDetail) => {
    if (product) qc.setQueryData(storeKey(storeId, "products", "detail", product.id), product);
    void qc.invalidateQueries({ queryKey: storeKey(storeId, "inventory") });
    void qc.invalidateQueries({ queryKey: storeKey(storeId, "products", "list") });
    void qc.invalidateQueries({ queryKey: storeKey(storeId, "locations") });
    if (!product) void qc.invalidateQueries({ queryKey: storeKey(storeId, "products", "detail") });
  };
}

export function useAdjustStock() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: InventoryAdjust) =>
      apiRequest<DetailResponse<InventoryRow>>("/inventory/adjustments", {
        method: "POST",
        body,
        storeId,
      }).then((r) => r.data),
    onSuccess: () => refresh(),
  });
}

export const STOCK_LABEL: Record<StockState, string> = {
  in_stock: "In stock",
  low: "Low stock",
  out: "Out of stock",
  untracked: "Not tracked",
};
export const STOCK_TONE = {
  in_stock: "success",
  low: "warning",
  out: "danger",
  untracked: "neutral",
} as const;

export const REASON_LABEL: Record<string, string> = {
  initial: "Initial stock",
  received: "Received",
  correction: "Correction (count)",
  damaged: "Damaged",
  shrinkage: "Shrinkage / theft",
  returned: "Returned",
  other: "Other",
};

/** “Notify me when it's back” requests from shoppers. */
export function useStockAlerts() {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "inventory", "stock-alerts"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<StockAlertView[]>>("/inventory/stock-alerts", { storeId, signal }),
  });
}

// ───────────── Locations ─────────────

/** Stock locations, main first (active ones, then deactivated). */
export function useLocations() {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "locations"),
    enabled: Boolean(storeId),
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<LocationView[]>>("/locations", { storeId, signal }).then(
        (r) => r.data,
      ),
  });
}

/** Active locations only, main first. */
export function useActiveLocations() {
  const q = useLocations();
  return { ...q, data: q.data?.filter((l) => l.status === "active") };
}

function useLocationsRefresh() {
  const qc = useQueryClient();
  const storeId = useStoreId();
  return () => {
    void qc.invalidateQueries({ queryKey: storeKey(storeId, "locations") });
    void qc.invalidateQueries({ queryKey: storeKey(storeId, "inventory") });
    void qc.invalidateQueries({ queryKey: storeKey(storeId, "products", "detail") });
  };
}

export function useCreateLocation() {
  const storeId = useStoreId();
  const refresh = useLocationsRefresh();
  return useMutation({
    mutationFn: (body: Partial<LocationCreate> & { name: string }) =>
      apiRequest<DetailResponse<LocationView>>("/locations", {
        method: "POST",
        body,
        storeId,
      }).then((r) => r.data),
    onSuccess: refresh,
  });
}

export function useUpdateLocation() {
  const storeId = useStoreId();
  const refresh = useLocationsRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<LocationUpdate> }) =>
      apiRequest<DetailResponse<LocationView>>(`/locations/${id}`, {
        method: "PATCH",
        body,
        storeId,
      }).then((r) => r.data),
    onSuccess: refresh,
  });
}

/** Saves one variant from its own page (fields, shipping, stock per location). */
export function useUpdateVariant() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<VariantUpdate> }) =>
      apiRequest<DetailResponse<ProductDetail>>(`/variants/${id}`, {
        method: "PATCH",
        body,
        storeId,
      }).then((r) => r.data),
    onSuccess: (p) => refresh(p),
  });
}
