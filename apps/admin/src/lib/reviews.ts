"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  DetailResponse,
  ListResponse,
  OrderReviewRequest,
  ReviewBulkResult,
  ReviewEmailKey,
  ReviewEmailPreview,
  ReviewEmailView,
  ReviewExcludedProduct,
  ReviewGoogleFeedView,
  ReviewRequestUsage,
  ReviewsDashboard,
  ReviewStats,
  ReviewView,
  ReviewWidgetsView,
  ReviewAttributeView,
  QuestionList,
  QuestionView,
} from "@cartforge/types";
import type {
  ReviewAttributeCreateInput,
  ReviewAttributeUpdateInput,
  ReviewBulkInput,
  ReviewEmailOverride,
  ReviewListQuery,
  ReviewUpdateInput,
  QuestionCreateInput,
  QuestionListQuery,
  QuestionUpdateInput,
} from "@cartforge/validation";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

const useStoreId = () => useSession().store?.store_id;

export type ReviewListParams = Partial<ReviewListQuery> &
  Pick<ReviewListQuery, "page" | "page_size" | "status" | "sort">;

export function useReviews(params: ReviewListParams, opts: { enabled?: boolean } = {}) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "reviews", "list", params),
    enabled: Boolean(storeId) && opts.enabled !== false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest<ListResponse<ReviewView>>("/reviews", {
        storeId,
        signal,
        query: Object.fromEntries(
          Object.entries(params).filter(([, v]) => v !== undefined && v !== ""),
        ),
      }),
  });
}

export function useReviewStats() {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "reviews", "stats"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<ReviewStats>>("/reviews/stats", { storeId, signal }).then(
        (r) => r.data,
      ),
  });
}

/** Dashboard for a period of whole days (YYYY-MM-DD, inclusive). Refreshed by every review change. */
export function useReviewsDashboard(range: { from: string; to: string }) {
  const storeId = useStoreId();
  return useQuery<ReviewsDashboard>({
    queryKey: storeKey(storeId, "reviews", "dashboard", range),
    enabled: Boolean(storeId),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<ReviewsDashboard>>("/reviews/dashboard", {
        storeId,
        signal,
        query: range,
      }).then((r) => r.data),
  });
}

/** What the Add review dialog sends (dates as ISO text). */
export interface ReviewCreateBody {
  product_id: string;
  rating: number;
  title?: string | null;
  body?: string;
  author_name: string;
  author_email?: string | null;
  submitted_at?: string;
  status?: "published" | "pending";
}

export type ReviewAction =
  | { kind: "update"; id: string; body: ReviewUpdateInput }
  | { kind: "delete"; id: string }
  | { kind: "bulk"; body: ReviewBulkInput }
  | { kind: "create"; body: ReviewCreateBody };

/** Every change refreshes the list, the counts and the stars summary. */
export function useReviewAction() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: ReviewAction): Promise<ReviewView | ReviewBulkResult | null> => {
      switch (a.kind) {
        case "update":
          return apiRequest<DetailResponse<ReviewView>>(`/reviews/${a.id}`, {
            method: "PATCH",
            body: a.body,
            storeId,
          }).then((r) => r.data);
        case "delete":
          return apiRequest(`/reviews/${a.id}`, { method: "DELETE", storeId }).then(() => null);
        case "bulk":
          return apiRequest<DetailResponse<ReviewBulkResult>>("/reviews/bulk", {
            method: "POST",
            body: a.body,
            storeId,
          }).then((r) => r.data);
        case "create":
          return apiRequest<DetailResponse<ReviewView>>("/reviews", {
            method: "POST",
            body: a.body,
            storeId,
          }).then((r) => r.data);
      }
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "reviews") }),
  });
}

/** Reloads the reviews list and counts (after an import). */
export function useRefreshReviews() {
  const qc = useQueryClient();
  const storeId = useSession().store?.store_id;
  return () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "reviews") });
}

/** This month's review requests against the plan's allowance (Dashboard meter). */
export function useReviewUsage() {
  const storeId = useStoreId();
  return useQuery<ReviewRequestUsage>({
    queryKey: storeKey(storeId, "reviews", "usage"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<ReviewRequestUsage>>("/reviews/usage", { storeId, signal }).then(
        (r) => r.data,
      ),
  });
}

/** Settings → Collecting → Google Shopping: the feed's address, review count and last change. */
export function useReviewGoogleFeed() {
  const storeId = useStoreId();
  return useQuery<ReviewGoogleFeedView>({
    queryKey: storeKey(storeId, "reviews", "google-feed"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<ReviewGoogleFeedView>>("/reviews/google-feed", {
        storeId,
        signal,
      }).then((r) => r.data),
  });
}

/** Settings → Collecting → More options: products left out of automatic requests. */
export function useReviewExcludedProducts() {
  const storeId = useStoreId();
  return useQuery<ReviewExcludedProduct[]>({
    queryKey: storeKey(storeId, "reviews", "excluded-products"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<ReviewExcludedProduct[]>>("/reviews/requests/excluded-products", {
        storeId,
        signal,
      }).then((r) => r.data),
  });
}

/** The "Review request" card on an order. */
export function useOrderReviewRequest(orderId: string, enabled: boolean) {
  const storeId = useStoreId();
  return useQuery<OrderReviewRequest>({
    queryKey: storeKey(storeId, "reviews", "order-request", orderId),
    enabled: Boolean(storeId) && enabled,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<OrderReviewRequest>>(`/reviews/requests/order/${orderId}`, {
        storeId,
        signal,
      }).then((r) => r.data),
  });
}

export type OrderRequestAction =
  | { kind: "send"; order_id: string; product_ids: string[] }
  | { kind: "cancel"; id: string };

export function useOrderReviewRequestAction(orderId: string) {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: OrderRequestAction) =>
      apiRequest<DetailResponse<OrderReviewRequest>>(
        a.kind === "send" ? "/reviews/requests" : `/reviews/requests/${a.id}/cancel`,
        {
          storeId,
          method: "POST",
          body: a.kind === "send" ? { order_id: a.order_id, product_ids: a.product_ids } : {},
        },
      ).then((r) => r.data),
    onSuccess: (data) =>
      qc.setQueryData(storeKey(storeId, "reviews", "order-request", orderId), data),
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "reviews") }),
  });
}

// ───────────── Settings → Emails (docs/APPS.md §6.2) ─────────────

/** Each email's words and blocks as saved. */
export function useReviewEmails() {
  const storeId = useStoreId();
  return useQuery<ReviewEmailView[]>({
    queryKey: storeKey(storeId, "reviews", "emails"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<ReviewEmailView[]>>("/reviews/emails", { storeId, signal }).then(
        (r) => r.data,
      ),
  });
}

/** The unsaved draft, rendered by the server with sample content (exactly what's sent). */
export function useReviewEmailPreview(key: ReviewEmailKey, draft: ReviewEmailOverride) {
  const storeId = useStoreId();
  return useQuery<ReviewEmailPreview>({
    queryKey: storeKey(storeId, "reviews", "email-preview", key, JSON.stringify(draft)),
    enabled: Boolean(storeId),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<ReviewEmailPreview>>(`/reviews/emails/${key}/preview`, {
        storeId,
        signal,
        method: "POST",
        body: draft,
      }).then((r) => r.data),
  });
}

export function useReviewEmailTest(key: ReviewEmailKey) {
  const storeId = useStoreId();
  return useMutation({
    mutationFn: (draft: ReviewEmailOverride) =>
      apiRequest<DetailResponse<{ to: string }>>(`/reviews/emails/${key}/test`, {
        storeId,
        method: "POST",
        body: draft,
      }).then((r) => r.data),
  });
}

/** One review (opened from the new-review email). */
export function useReview(id: string | null) {
  const storeId = useStoreId();
  return useQuery<ReviewView>({
    queryKey: storeKey(storeId, "reviews", "one", id),
    enabled: Boolean(storeId && id),
    retry: false,
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<ReviewView>>(`/reviews/${id}`, { storeId, signal }).then(
        (r) => r.data,
      ),
  });
}

// ───────────── Settings → Look → Widgets (docs/APPS.md §6.4) ─────────────

/** Which review widgets the live theme has. */
export function useReviewWidgets() {
  const storeId = useStoreId();
  return useQuery<ReviewWidgetsView>({
    queryKey: storeKey(storeId, "reviews", "widgets"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<ReviewWidgetsView>>("/reviews/widgets", { storeId, signal }).then(
        (r) => r.data,
      ),
  });
}

/** "Add to theme": the widget goes in its place in the live theme. */
export function useAddReviewWidget() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (key: string) =>
      apiRequest<DetailResponse<ReviewWidgetsView>>(`/reviews/widgets/${key}`, {
        storeId,
        method: "POST",
      }).then((r) => r.data),
    onSuccess: (data) => qc.setQueryData(storeKey(storeId, "reviews", "widgets"), data),
  });
}

/** Settings → Collecting → Extra questions. */
export function useReviewAttributes() {
  const storeId = useStoreId();
  return useQuery<ReviewAttributeView[]>({
    queryKey: storeKey(storeId, "reviews", "attributes"),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<ListResponse<ReviewAttributeView>>("/reviews/attributes", {
        storeId,
        signal,
      }).then((r) => r.data),
  });
}

export type ReviewAttributeAction =
  | { kind: "create"; body: ReviewAttributeCreateInput }
  | { kind: "update"; id: string; body: ReviewAttributeUpdateInput }
  | { kind: "delete"; id: string }
  | { kind: "order"; ids: string[] };

/** Every change returns the whole list, in order. */
export function useReviewAttributeAction() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: ReviewAttributeAction) => {
      const [path, method, body]: [string, "POST" | "PATCH" | "DELETE", unknown] =
        a.kind === "create"
          ? ["/reviews/attributes", "POST", a.body]
          : a.kind === "update"
            ? [`/reviews/attributes/${a.id}`, "PATCH", a.body]
            : a.kind === "delete"
              ? [`/reviews/attributes/${a.id}`, "DELETE", undefined]
              : ["/reviews/attributes/order", "POST", { ids: a.ids }];
      return apiRequest<DetailResponse<ReviewAttributeView[]>>(path, {
        storeId,
        method,
        body,
      }).then((r) => r.data);
    },
    onSuccess: (data, a) => {
      qc.setQueryData(storeKey(storeId, "reviews", "attributes"), data);
      // Answers show on each review; deleting a question removes them.
      if (a.kind !== "order")
        void qc.invalidateQueries({ queryKey: storeKey(storeId, "reviews", "list") });
    },
  });
}

export type QuestionListParams = Partial<QuestionListQuery> &
  Pick<QuestionListQuery, "page" | "page_size" | "status">;

/** Apps → Reviews → Questions: one tab of questions, with every tab's count. */
export function useQuestions(params: QuestionListParams) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "reviews", "questions", "list", params),
    enabled: Boolean(storeId),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest<QuestionList>("/reviews/questions", {
        storeId,
        signal,
        query: Object.fromEntries(
          Object.entries(params).filter(([, v]) => v !== undefined && v !== ""),
        ),
      }),
  });
}

/** One question (the new-question email links to it). */
export function useQuestion(id: string) {
  const storeId = useStoreId();
  return useQuery({
    queryKey: storeKey(storeId, "reviews", "questions", "one", id),
    enabled: Boolean(storeId),
    queryFn: ({ signal }) =>
      apiRequest<DetailResponse<QuestionView>>(`/reviews/questions/${id}`, {
        storeId,
        signal,
      }).then((r) => r.data),
  });
}

export type QuestionAction =
  | { kind: "create"; body: QuestionCreateInput }
  | { kind: "update"; id: string; body: QuestionUpdateInput }
  | { kind: "delete"; id: string };

export function useQuestionAction() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: QuestionAction): Promise<QuestionView | null> =>
      a.kind === "delete"
        ? apiRequest(`/reviews/questions/${a.id}`, { method: "DELETE", storeId }).then(() => null)
        : apiRequest<DetailResponse<QuestionView>>(
            a.kind === "create" ? "/reviews/questions" : `/reviews/questions/${a.id}`,
            { method: a.kind === "create" ? "POST" : "PATCH", body: a.body, storeId },
          ).then((r) => r.data),
    onSettled: () =>
      void qc.invalidateQueries({ queryKey: storeKey(storeId, "reviews", "questions") }),
  });
}

export type ReviewHighlightAction =
  | { kind: "add"; review_id: string; text: string }
  | { kind: "remove"; review_id: string; id: string };

/** "Add highlight" and removing one: the review comes back with its highlights. */
export function useReviewHighlightAction() {
  const storeId = useStoreId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: ReviewHighlightAction) =>
      apiRequest<DetailResponse<ReviewView>>(
        a.kind === "add"
          ? `/reviews/${a.review_id}/highlights`
          : `/reviews/${a.review_id}/highlights/${a.id}`,
        {
          storeId,
          method: a.kind === "add" ? "POST" : "DELETE",
          body: a.kind === "add" ? { text: a.text } : undefined,
        },
      ).then((r) => r.data),
    onSettled: () => void qc.invalidateQueries({ queryKey: storeKey(storeId, "reviews") }),
  });
}
