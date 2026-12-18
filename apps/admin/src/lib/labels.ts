"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CollectionLabelsView,
  DetailResponse,
  LabelView,
  ProductLabelsView,
  StorefrontThemePayload,
} from "@cartforge/types";
import type { LabelInput, ProductLabelsInput } from "@cartforge/validation";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

const useStoreId = () => useSession().store?.store_id;

/** The live theme's colors and label shape, so admin label chips look like the shop's. */
export interface LabelLook {
  bg: string;
  text: string;
  sale: string;
  radius: string;
}

const HEX = /^#[0-9a-f]{3,8}$/i;

export function useLabelLook(): LabelLook | null {
  const storeId = useStoreId();
  const q = useQuery({
    queryKey: storeKey(storeId, "labels", "look"),
    enabled: Boolean(storeId),
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<StorefrontThemePayload>>("/storefront/theme", {
        storeId,
        signal,
      }).then((r) => r.data),
  });
  // `data` is the theme as stored (unknown to the type): read only what's needed, checked.
  const theme = q.data?.data as
    | { color_schemes?: { background: string; text: string }[]; settings?: unknown }
    | null
    | undefined;
  const scheme = theme?.color_schemes?.[0];
  const settings = (theme?.settings ?? {}) as Record<string, unknown>;
  const sale = String(settings.sale_color ?? "");
  if (!scheme || !HEX.test(scheme.background) || !HEX.test(scheme.text)) return null;
  return {
    bg: scheme.background,
    text: scheme.text,
    sale: HEX.test(sale) ? sale : scheme.text,
    radius: settings.label_shape === "square" ? "0px" : "999px",
  };
}

/** A label's colors as the shop paints them (mirrors the storefront's .sf-label-* rules). */
export function labelLookStyle(
  look: LabelLook,
  style: LabelView["style"],
  bg?: string | null,
  fg?: string | null,
): { background: string; color: string; borderRadius: string } {
  const r = look.radius;
  if (style === "custom" && bg && fg) return { background: bg, color: fg, borderRadius: r };
  if (style === "tint")
    return {
      background: `color-mix(in srgb, ${look.sale} 12%, ${look.bg})`,
      color: look.sale,
      borderRadius: r,
    };
  if (style === "dark") return { background: look.text, color: look.bg, borderRadius: r };
  return {
    background: `color-mix(in srgb, ${look.bg} 94%, ${look.text})`,
    color: look.text,
    borderRadius: r,
  };
}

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
