"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  DetailResponse,
  WishlistDashboard,
  WishlistEmailPreview,
  WishlistRequestView,
  WishlistWantedProduct,
} from "@cartforge/types";
import type { WishlistEmailDraft } from "@cartforge/validation";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

const useStoreId = () => useSession().store?.store_id;
const clean = (o: object) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ""));

export function useWishlistDashboard(range: { from: string; to: string }) {
  const storeId = useStoreId();
  return useQuery<WishlistDashboard>({
    queryKey: storeKey(storeId, "wishlist", "dashboard", range),
    enabled: Boolean(storeId),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<WishlistDashboard>>("/wishlist/dashboard", {
        storeId,
        signal,
        query: range,
      }).then((r) => r.data),
  });
}

export interface WantedParams {
  filter: "all" | "sold_out" | "low";
  q?: string;
}

export function useMostWanted(params: WantedParams) {
  const storeId = useStoreId();
  return useQuery<WishlistWantedProduct[]>({
    queryKey: storeKey(storeId, "wishlist", "most-wanted", params),
    enabled: Boolean(storeId),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<WishlistWantedProduct[]>>("/wishlist/most-wanted", {
        storeId,
        signal,
        query: clean(params),
      }).then((r) => r.data),
  });
}

export interface RequestParams {
  status: "all" | "waiting" | "sent";
  q?: string;
  page: number;
  page_size: number;
}

export function useWishlistRequests(params: RequestParams) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "wishlist", "requests", params),
    enabled: Boolean(storeId),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest<{ data: WishlistRequestView[]; total: number; waiting: number; sent: number }>(
        "/wishlist/requests",
        { storeId, signal, query: clean(params) },
      ),
  });
}

/** "Email N waiting now" on Most wanted: sends to everyone waiting for sizes that are back. */
export function useNotifyNow() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (productId: string) =>
      apiRequest<DetailResponse<{ sent: number }>>(`/wishlist/most-wanted/${productId}/notify`, {
        method: "POST",
        storeId,
      }).then((r) => r.data),
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "wishlist") }),
  });
}

export function useRefreshWishlist() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "wishlist") });
}

/** Emails tab: the draft words of one email, rendered with sample content. */
export function useWishlistEmailPreview(draft: WishlistEmailDraft) {
  const storeId = useStoreId();
  return useQuery<WishlistEmailPreview>({
    queryKey: storeKey(storeId, "wishlist", "email-preview", JSON.stringify(draft)),
    enabled: Boolean(storeId),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<WishlistEmailPreview>>("/wishlist/emails/preview", {
        storeId,
        signal,
        method: "POST",
        body: draft,
      }).then((r) => r.data),
  });
}

/** "Send me a test": the draft, with sample content, to the signed-in staff member. */
export function useWishlistEmailTest() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (draft: WishlistEmailDraft) =>
      apiRequest<DetailResponse<{ to: string }>>("/wishlist/emails/test", {
        storeId,
        method: "POST",
        body: draft,
      }).then((r) => r.data),
    // The test ticks a Getting started step, kept in the app's settings.
    onSuccess: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "apps") }),
  });
}
