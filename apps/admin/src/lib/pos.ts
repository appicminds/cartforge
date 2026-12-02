"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  DetailResponse,
  PosActivity,
  PosFlag,
  PosPairingCode,
  PosRegisterSummary,
  PosStaffRow,
} from "@cartforge/types";
import type {
  PosStaffSetInput,
  RegisterCreateInput,
  RegisterUpdateInput,
} from "@cartforge/validation";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

/** Point of Sale admin (docs/POS.md): registers, devices, staff PINs, sync flags. */

const useStoreId = () => useSession().store?.store_id;

export const TENDER_LABEL = { cash: "Cash", card: "Card", wallet: "Wallet / Raast" } as const;

export function useRegisters(includeArchived = false) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "pos", "registers", { includeArchived }),
    enabled: Boolean(storeId),
    // Shows devices' "last seen", so keep it fresh while the page is open.
    refetchInterval: 30_000,
    queryFn: ({ signal }) =>
      apiRequest<{ data: PosRegisterSummary[] }>("/pos/registers", {
        storeId,
        signal,
        query: { include_archived: String(includeArchived) },
      }).then((r) => r.data),
  });
}

export function usePosStaff() {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "pos", "staff"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<{ data: PosStaffRow[] }>("/pos/staff", { storeId, signal }).then((r) => r.data),
  });
}

export function usePosActivity(enabled: boolean) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "pos", "activity"),
    enabled: Boolean(storeId) && enabled,
    queryFn: ({ signal }) =>
      apiRequest<{ data: PosActivity[] }>("/pos/activity", { storeId, signal }).then((r) => r.data),
  });
}

export function usePosFlags(status: "open" | "resolved") {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "pos", "flags", status),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<{ data: PosFlag[] }>("/pos/flags", { storeId, signal, query: { status } }).then(
        (r) => r.data,
      ),
  });
}

function useRefresh() {
  const qc = useQueryClient();
  const storeId = useStoreId();
  return () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "pos") });
}

export function useSaveRegister() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: RegisterCreateInput | RegisterUpdateInput }) =>
      apiRequest<DetailResponse<PosRegisterSummary>>(
        id ? `/pos/registers/${id}` : "/pos/registers",
        { method: id ? "PATCH" : "POST", body, storeId },
      ).then((r) => r.data),
    onSuccess: refresh,
  });
}

export function useArchiveRegister() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<DetailResponse<PosRegisterSummary>>(`/pos/registers/${id}/archive`, {
        method: "POST",
        storeId,
      }).then((r) => r.data),
    onSuccess: refresh,
  });
}

export function usePairingCode() {
  const storeId = useStoreId();
  return useMutation({
    mutationFn: (registerId: string) =>
      apiRequest<DetailResponse<PosPairingCode>>(`/pos/registers/${registerId}/pairing-code`, {
        method: "POST",
        storeId,
      }).then((r) => r.data),
  });
}

export function useRevokeDevice() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (deviceId: string) =>
      apiRequest<void>(`/pos/devices/${deviceId}/revoke`, { method: "POST", storeId }),
    onSuccess: refresh,
  });
}

/** Asks a device to reload its settings, catalog and app at its next contact (POS-3). */
export function useRefreshDevice() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (deviceId: string) =>
      apiRequest<void>(`/pos/devices/${deviceId}/refresh`, { method: "POST", storeId }),
    onSuccess: refresh,
  });
}

export function useSetPosStaff() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: PosStaffSetInput) =>
      apiRequest<DetailResponse<PosStaffRow>>("/pos/staff", { method: "PUT", body, storeId }).then(
        (r) => r.data,
      ),
    onSuccess: refresh,
  });
}

export function useRemovePosStaff() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (userId: string) =>
      apiRequest<void>(`/pos/staff/${userId}`, { method: "DELETE", storeId }),
    onSuccess: refresh,
  });
}

export function useResolveFlag() {
  const storeId = useStoreId();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<void>(`/pos/flags/${id}/resolve`, { method: "POST", storeId }),
    onSuccess: refresh,
  });
}
