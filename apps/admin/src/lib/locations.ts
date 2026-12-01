"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  DetailResponse,
  InventoryLocationSummary,
  ListResponse,
  LocationLevel,
  StockTransferSummary,
} from "@cartforge/types";
import type {
  LocationCreateInput,
  LocationUpdateInput,
  StockTransferRequest,
} from "@cartforge/validation";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

/** Stock locations and transfers between them (POS-0, docs/POS.md). */

const useStoreId = () => useSession().store?.store_id;

export const LOCATION_KIND_LABEL = { shop: "Shop", warehouse: "Warehouse" } as const;

export function useLocations(includeArchived = false) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "inventory", "locations", { includeArchived }),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<{ data: InventoryLocationSummary[] }>("/inventory/locations", {
        storeId,
        signal,
        query: { include_archived: String(includeArchived) },
      }).then((r) => r.data),
  });
}

export function useLevels(variantId: string | null) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "inventory", "levels", variantId),
    enabled: Boolean(storeId && variantId),
    queryFn: ({ signal }) =>
      apiRequest<{ data: LocationLevel[] }>("/inventory/levels", {
        storeId,
        signal,
        query: { variant_id: variantId! },
      }).then((r) => r.data),
  });
}

export function useTransfers(params: { page: number; page_size: number; location_id?: string }) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "inventory", "transfers", params),
    enabled: Boolean(storeId),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest<ListResponse<StockTransferSummary>>("/inventory/transfers", {
        storeId,
        signal,
        query: { ...params },
      }),
  });
}

/** Anything about stock or locations changed: refresh inventory views and product stock. */
function useRefresh() {
  const qc = useQueryClient();
  const storeId = useStoreId();
  return () => {
    void qc.invalidateQueries({ queryKey: storeKey(storeId, "inventory") });
    void qc.invalidateQueries({ queryKey: storeKey(storeId, "products") });
  };
}

export function useCreateLocation() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: LocationCreateInput) =>
      apiRequest<DetailResponse<InventoryLocationSummary>>("/inventory/locations", {
        method: "POST",
        body,
        storeId,
      }).then((r) => r.data),
    onSuccess: refresh,
  });
}

export function useUpdateLocation() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: LocationUpdateInput }) =>
      apiRequest<DetailResponse<InventoryLocationSummary>>(`/inventory/locations/${id}`, {
        method: "PATCH",
        body,
        storeId,
      }).then((r) => r.data),
    onSuccess: refresh,
  });
}

export function useLocationAction() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: "archive" | "restore" | "make-default" }) =>
      apiRequest<DetailResponse<InventoryLocationSummary>>(`/inventory/locations/${id}/${action}`, {
        method: "POST",
        storeId,
      }).then((r) => r.data),
    onSuccess: refresh,
  });
}

export function useCreateTransfer() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: StockTransferRequest) =>
      apiRequest<DetailResponse<StockTransferSummary>>("/inventory/transfers", {
        method: "POST",
        body,
        storeId,
      }).then((r) => r.data),
    onSuccess: refresh,
  });
}
