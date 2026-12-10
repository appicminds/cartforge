"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DetailResponse, StoreAppDetail, StoreAppView } from "@cartforge/types";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

const useStoreId = () => useSession().store?.store_id;

/** Every app in the App Store with this store's install state (also feeds the sidebar). */
export function useApps() {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "apps"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<StoreAppView[]>>("/apps", { storeId, signal }).then((r) => r.data),
  });
}

/** Keys of the installed apps (the theme editor offers their sections and blocks). */
export function useInstalledAppKeys(): string[] {
  const apps = useApps().data;
  return (apps ?? []).filter((a) => a.installed).map((a) => a.key);
}

export function useApp(key: string) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "apps", key),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<StoreAppDetail>>(`/apps/${encodeURIComponent(key)}`, {
        storeId,
        signal,
      }).then((r) => r.data),
  });
}

export type AppAction =
  | { kind: "install"; key: string }
  | { kind: "uninstall"; key: string }
  | { kind: "settings"; key: string; body: Record<string, unknown> };

export function useAppAction() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: AppAction) => {
      const path = `/apps/${encodeURIComponent(a.key)}`;
      const req =
        a.kind === "install"
          ? apiRequest<DetailResponse<StoreAppDetail>>(`${path}/install`, {
              method: "POST",
              storeId,
            })
          : a.kind === "uninstall"
            ? apiRequest<DetailResponse<StoreAppDetail>>(path, { method: "DELETE", storeId })
            : apiRequest<DetailResponse<StoreAppDetail>>(`${path}/settings`, {
                method: "PATCH",
                body: a.body,
                storeId,
              });
      return req.then((r) => r.data);
    },
    onSuccess: (data, a) => qc.setQueryData(storeKey(storeId, "apps", a.key), data),
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "apps") }),
  });
}
