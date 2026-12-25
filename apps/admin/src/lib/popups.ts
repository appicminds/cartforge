"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  DetailResponse,
  ListResponse,
  PopupsDashboard,
  SignupFormListItem,
  SignupFormView,
  SignupGoal,
  SignupSubscriberView,
  SignupTemplate,
} from "@cartforge/types";
import type { SignupFormCreateInput, SignupFormUpdateInput } from "@cartforge/validation";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

const useStoreId = () => useSession().store?.store_id;
const clean = (o: object) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ""));

export function usePopupsDashboard(range: { from: string; to: string }) {
  const storeId = useStoreId();
  return useQuery<PopupsDashboard>({
    queryKey: storeKey(storeId, "popups", "dashboard", range),
    enabled: Boolean(storeId),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<PopupsDashboard>>("/popups/dashboard", {
        storeId,
        signal,
        query: range,
      }).then((r) => r.data),
  });
}

export function useSignupTemplates(goal: SignupGoal) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "popups", "templates", goal),
    enabled: Boolean(storeId),
    staleTime: Infinity,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<SignupTemplate[]>>("/popups/templates", {
        storeId,
        signal,
        query: { goal },
      }).then((r) => r.data),
  });
}

export interface FormListParams {
  page: number;
  page_size: number;
  status: "all" | "on" | "off" | "draft";
  q?: string;
}

export function useSignupForms(params: FormListParams) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "popups", "forms", params),
    enabled: Boolean(storeId),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest<ListResponse<SignupFormListItem>>("/popups/forms", {
        storeId,
        signal,
        query: clean(params),
      }),
  });
}

export function useSignupForm(id: string) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "popups", "form", id),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<SignupFormView>>(`/popups/forms/${id}`, { storeId, signal }).then(
        (r) => r.data,
      ),
  });
}

export interface SubscriberParams {
  page: number;
  page_size: number;
  q?: string;
  form_id?: string;
}

export function useSubscribers(params: SubscriberParams) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "popups", "subscribers", params),
    enabled: Boolean(storeId),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest<ListResponse<SignupSubscriberView>>("/popups/subscribers", {
        storeId,
        signal,
        query: clean(params),
      }),
  });
}

export type FormAction =
  | { kind: "create"; body: SignupFormCreateInput }
  | { kind: "update"; id: string; body: SignupFormUpdateInput }
  | { kind: "status"; id: string; status: "on" | "off" }
  | { kind: "duplicate"; id: string }
  | { kind: "delete"; id: string };

export function useFormAction() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: FormAction): Promise<SignupFormView | null> => {
      const base = "/popups/forms";
      switch (a.kind) {
        case "create":
          return (
            await apiRequest<DetailResponse<SignupFormView>>(base, {
              method: "POST",
              body: a.body,
              storeId,
            })
          ).data;
        case "update":
          return (
            await apiRequest<DetailResponse<SignupFormView>>(`${base}/${a.id}`, {
              method: "PATCH",
              body: a.body,
              storeId,
            })
          ).data;
        case "status":
          return (
            await apiRequest<DetailResponse<SignupFormView>>(`${base}/${a.id}/status`, {
              method: "POST",
              body: { status: a.status },
              storeId,
            })
          ).data;
        case "duplicate":
          return (
            await apiRequest<DetailResponse<SignupFormView>>(`${base}/${a.id}/duplicate`, {
              method: "POST",
              storeId,
            })
          ).data;
        case "delete":
          await apiRequest<void>(`${base}/${a.id}`, { method: "DELETE", storeId });
          return null;
      }
    },
    onSuccess: (data) => {
      if (data) qc.setQueryData(storeKey(storeId, "popups", "form", data.id), data);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "popups") }),
  });
}

export function useRefreshPopups() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "popups") });
}
