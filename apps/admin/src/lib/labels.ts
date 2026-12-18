"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CollectionLabelsView,
  DetailResponse,
  LabelView,
  ProductLabelsView,
} from "@cartforge/types";
import type { LabelInput, ProductLabelsInput } from "@cartforge/validation";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

const useStoreId = () => useSession().store?.store_id;

export function useLabels() {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "labels"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<LabelView[]>>("/labels", { storeId, signal }).then((r) => r.data),
  });
}

export function useLabelAction() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      a:
        | { kind: "save"; id?: string; body: LabelInput }
        | { kind: "remove"; id: string }
        | { kind: "order"; ids: string[] },
    ): Promise<unknown> =>
      a.kind === "remove"
        ? apiRequest(`/labels/${a.id}`, { method: "DELETE", storeId })
        : a.kind === "order"
          ? apiRequest("/labels/order", { method: "PUT", body: { ids: a.ids }, storeId })
          : apiRequest<DetailResponse<LabelView>>(a.id ? `/labels/${a.id}` : "/labels", {
              method: a.id ? "PUT" : "POST",
              body: a.body,
              storeId,
            }).then((r) => r.data),
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "labels") }),
  });
}

export function useProductLabels(productId: string | undefined) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "labels", "product", productId),
    enabled: Boolean(storeId && productId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<ProductLabelsView>>(`/labels/products/${productId}`, {
        storeId,
        signal,
      }).then((r) => r.data),
  });
}

export function useSetProductLabels(productId: string | undefined) {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ProductLabelsInput) =>
      apiRequest<DetailResponse<ProductLabelsView>>(`/labels/products/${productId}`, {
        method: "PUT",
        body,
        storeId,
      }).then((r) => r.data),
    // Show the saved picks straight away, before the refetch lands.
    onSuccess: (data) => qc.setQueryData(storeKey(storeId, "labels", "product", productId), data),
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "labels") }),
  });
}

export function useCollectionLabels(collectionId: string) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "labels", "collection", collectionId),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<CollectionLabelsView>>(`/labels/collections/${collectionId}`, {
        storeId,
        signal,
      }).then((r) => r.data),
  });
}

export function useSetCollectionLabels(collectionId: string) {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (label_ids: string[]) =>
      apiRequest<DetailResponse<CollectionLabelsView>>(`/labels/collections/${collectionId}`, {
        method: "PUT",
        body: { label_ids },
        storeId,
      }).then((r) => r.data),
    onSuccess: (data) =>
      qc.setQueryData(storeKey(storeId, "labels", "collection", collectionId), data),
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "labels") }),
  });
}

export function useBulkLabel() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { label_id: string; action: "add" | "remove"; product_ids: string[] }) =>
      apiRequest<DetailResponse<{ updated: number; skipped: number }>>("/labels/bulk", {
        method: "POST",
        body,
        storeId,
      }).then((r) => r.data),
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "labels") }),
  });
}

/** How each style looks in the admin (close to the storefront's). */
export const LABEL_STYLE_CLASS: Record<LabelView["style"], string> = {
  neutral: "bg-surface-sunken text-fg",
  tint: "bg-[#8c5539]/10 text-[#8c5539]",
  dark: "bg-fg text-surface",
  custom: "bg-surface-sunken text-fg",
};

export const AUTO_RULES: Record<string, string> = {
  new: "Products published in the last {days} days",
  new_to_sale: "Products that joined a running sale in the last {days} days",
  further_reduction: "Products a running sale took below their earlier sale price",
  back_in_stock: "Products that came back in stock in the last {days} days",
  low_stock: "Products where every size that's left has only a few pieces",
};
