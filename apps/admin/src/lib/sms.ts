"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SmsSettingsView } from "@cartforge/types";
import type { SmsSettingsRequest } from "@cartforge/validation";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

/** Settings → SMS: the provider that texts POS receipts (POS-2). */
export function useSmsSettings() {
  const storeId = useSession().store?.store_id;
  return useQuery({
    queryKey: storeKey(storeId, "settings", "sms"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<{ data: SmsSettingsView | null }>("/settings/sms", { storeId, signal }).then(
        (r) => r.data,
      ),
  });
}

export function useSaveSmsSettings() {
  const storeId = useSession().store?.store_id;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SmsSettingsRequest) =>
      apiRequest<{ data: SmsSettingsView }>("/settings/sms", { method: "PUT", body, storeId }).then(
        (r) => r.data,
      ),
    onSuccess: (data) => qc.setQueryData(storeKey(storeId, "settings", "sms"), data),
  });
}
