"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DetailResponse, StoreColorView } from "@cartforge/types";
import type { StoreColorInput, StoreColorUpdateInput } from "@cartforge/validation";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

/** The store's colour library (Settings → Colors), offered on every colour option. */
export function useStoreColors() {
  const storeId = useSession().store?.store_id;
  return useQuery({
    queryKey: storeKey(storeId, "colors"),
    queryFn: () =>
      apiRequest<{ data: StoreColorView[] }>("/colors", { storeId }).then((r) => r.data),
    enabled: !!storeId,
    staleTime: 60_000,
  });
}

/** Add, change or delete a library colour. Changes reach every product that uses it. */
export function useSaveStoreColor() {
  const storeId = useSession().store?.store_id;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      a:
        | { kind: "create"; body: StoreColorInput }
        | { kind: "update"; id: string; body: StoreColorUpdateInput }
        | { kind: "remove"; id: string },
    ): Promise<StoreColorView | null> =>
      a.kind === "remove"
        ? apiRequest(`/colors/${a.id}`, { method: "DELETE", storeId }).then(() => null)
        : apiRequest<DetailResponse<StoreColorView>>(
            a.kind === "update" ? `/colors/${a.id}` : "/colors",
            { method: a.kind === "update" ? "PATCH" : "POST", body: a.body, storeId },
          ).then((r) => r.data),
    // Products aren't refetched here: one may be open with unsaved changes.
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "colors") }),
  });
}
