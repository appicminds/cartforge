"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DetailResponse, EmailDomainView, StoreSummary } from "@cartforge/types";
import type { StoreComingSoonInput, StoreSettingsInput } from "@cartforge/validation";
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

/** Settings → Coming soon: turn the coming-soon page on or off. */
export function useSaveComingSoon() {
  const storeId = useSession().store?.store_id;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: StoreComingSoonInput) =>
      apiRequest<DetailResponse<StoreSummary>>("/store/coming-soon", {
        method: "PUT",
        body,
        storeId,
      }).then((r) => r.data),
    onSuccess: (data) => qc.setQueryData(storeKey(storeId, "settings"), data),
  });
}

/** A link that shows the store past the coming-soon page (for staff, 7 days). */
export function useStaffStoreLink() {
  const storeId = useSession().store?.store_id;
  return useMutation({
    mutationFn: () =>
      apiRequest<DetailResponse<{ url: string; expires_at: string }>>(
        "/store/coming-soon/staff-link",
        { method: "POST", storeId },
      ).then((r) => r.data),
  });
}

/** Settings → General → Email sender: who store emails come from, and the domain's records. */
export function useEmailDomain() {
  const storeId = useSession().store?.store_id;
  return useQuery({
    queryKey: storeKey(storeId, "email-domain"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<EmailDomainView>>("/store/email-domain", { storeId, signal }).then(
        (r) => r.data,
      ),
  });
}

/** start: get the DNS records · check: look them up now · stop: back to the platform address. */
export function useEmailDomainAction() {
  const storeId = useSession().store?.store_id;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: "start" | "check" | "stop") =>
      apiRequest<DetailResponse<EmailDomainView>>(
        action === "check" ? "/store/email-domain/check" : "/store/email-domain",
        { method: action === "stop" ? "DELETE" : "POST", storeId },
      ).then((r) => r.data),
    onSuccess: (data) => qc.setQueryData(storeKey(storeId, "email-domain"), data),
  });
}
