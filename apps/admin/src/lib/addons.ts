"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AddonGroupView,
  DetailResponse,
  ProductAddonView,
  ProductDetail,
} from "@cartforge/types";
import type { AddonGroupInput } from "@cartforge/validation";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

const useStoreId = () => useSession().store?.store_id;

export function useAddons() {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "addons"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<AddonGroupView[]>>("/addons", { storeId, signal }).then(
        (r) => r.data,
      ),
  });
}

export function useAddon(id: string | undefined) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "addons", id),
    enabled: Boolean(storeId && id),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<AddonGroupView>>(`/addons/${id}`, { storeId, signal }).then(
        (r) => r.data,
      ),
  });
}

export function useAddonAction() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      a: { kind: "save"; id?: string; body: AddonGroupInput } | { kind: "remove"; id: string },
    ) =>
      a.kind === "remove"
        ? apiRequest(`/addons/${a.id}`, { method: "DELETE", storeId }).then(() => null)
        : apiRequest<DetailResponse<AddonGroupView>>(a.id ? `/addons/${a.id}` : "/addons", {
            method: a.id ? "PUT" : "POST",
            body: a.body,
            storeId,
          }).then((r) => r.data),
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "addons") }),
  });
}

export function useProductAddons(productId: string) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "addons", "product", productId),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<ProductAddonView[]>>(`/addons/products/${productId}`, {
        storeId,
        signal,
      }).then((r) => r.data),
  });
}

export function useSetProductAddon(productId: string) {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { group_id: string; enabled: boolean }) =>
      apiRequest<DetailResponse<ProductAddonView[]>>(`/addons/products/${productId}`, {
        method: "PUT",
        body,
        storeId,
      }).then((r) => r.data),
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "addons") }),
  });
}

/** Variants of a product, for linking an add-on option to it (off until a product is chosen). */
export function useProductVariants(productId: string) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "products", "detail", productId),
    enabled: Boolean(storeId && productId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<ProductDetail>>(`/products/${productId}`, { storeId, signal }).then(
        (r) => r.data,
      ),
  });
}
