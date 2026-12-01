"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DetailResponse, StoreSummary } from "@cartforge/types";
import type { StoreSettingsInput } from "@cartforge/validation";
import { apiRequest } from "./api-client";
import { meQueryKey, storeKey, useSession } from "./session";

export function useStoreSettings() {
  const storeId = useSession().store?.store_id;
  return useQuery({
    queryKey: storeKey(storeId, "settings"),
    enabled: Boolean(storeId),
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<StoreSummary>>("/store", { storeId, signal }).then((r) => r.data),
  });
}

/** Settings → General: save the store's details and defaults. */
export function useSaveStoreSettings() {
  const storeId = useSession().store?.store_id;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: StoreSettingsInput) =>
      apiRequest<DetailResponse<StoreSummary>>("/store", { method: "PUT", body, storeId }).then(
        (r) => r.data,
      ),
    onSuccess: (data) => {
      qc.setQueryData(storeKey(storeId, "settings"), data);
      // The store name also shows in the top bar and store list.
      void qc.invalidateQueries({ queryKey: meQueryKey });
    },
  });
}
