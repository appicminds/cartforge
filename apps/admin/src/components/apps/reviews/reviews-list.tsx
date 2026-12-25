"use client";

import { useEffect, useMemo, useState } from "react";
import { MessageSquareText, Plus, Search } from "lucide-react";
import { PERMISSIONS, type ReviewStats, type ReviewStatus } from "@cartforge/types";
import type { ReviewBulkInput, ReviewListQuery } from "@cartforge/validation";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Pagination,
  Select,
  Skeleton,
  Tabs,
  useToast,
} from "@cartforge/ui";
import { ExportButton } from "@/components/csv/export-button";
import { ImportButton } from "@/components/csv/import-button";
import {
  useRefreshReviews,
  useReviewAction,
  useReviewStats,
  useReviews,
  type ReviewListParams,
} from "@/lib/reviews";
import { useSession } from "@/lib/session";
import { useDebounced } from "@/lib/use-debounced";
import { AddReviewDialog } from "./add-review-dialog";
import { ReviewCard, STATUS_LABEL } from "./review-card";
import { Stars, formatRating } from "./stars";

type Tab = ReviewStatus | "all";
const TAB_ORDER: Tab[] = ["published", "pending", "hidden", "spam", "all"];
const PAGE_SIZES = [10, 25, 50];

type Filters = Pick<
  ReviewListParams,
  "rating" | "verified" | "has_media" | "featured" | "reported"
> & {
  sort: ReviewListQuery["sort"];
  /** Written in the last N days. */
  days?: number;
};
const daysAgo = (n: number) =>
  new Date(Date.now() - (n - 1) * 86_400_000).toISOString().slice(0, 10);
const NO_FILTERS: Filters = { sort: "newest" };

/** Apps → Reviews → Reviews: the moderation list. */
export function ReviewsList() {
  const toast = useToast();
  const { can } = useSession();
  const canModerate = can(PERMISSIONS.REVIEWS_MODERATE);
  const stats = useReviewStats();
  const action = useReviewAction();
  const refresh = useRefreshReviews();

  const [tab, setTab] = useState<Tab | null>(null);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim(), 300);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [adding, setAdding] = useState(false);

  // Open on Pending when reviews are waiting for approval, else on Published. Chosen
  // once, so publishing the last pending review doesn't move the merchant away.
  const counts = stats.data?.counts;
  useEffect(() => {
    if (counts && tab === null) setTab(counts.pending > 0 ? "pending" : "published");
  }, [counts, tab]);
  const activeTab: Tab = tab ?? "published";

  const { days, ...rest } = filters;
  const params: ReviewListParams = {
    status: activeTab,
    page,
    page_size: pageSize,
    q: q || undefined,
    from: days ? daysAgo(days) : undefined,
    ...rest,
  };
  const list = useReviews(params, { enabled: tab !== null });
  const rows = list.data?.data ?? [];

  // A new view starts on page 1 with nothing selected.
  const viewKey = JSON.stringify([activeTab, filters, q, pageSize]);
  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [viewKey]);
  useEffect(() => setSelected(new Set()), [page]);

  const tabs = useMemo(
    () =>
      TAB_ORDER.map((t) => {
        const n =
          t === "all" ? counts && Object.values(counts).reduce((a, b) => a + b, 0) : counts?.[t];
        const label = t === "all" ? "All" : STATUS_LABEL[t];
        return { value: t, label: n === undefined ? label : `${label} (${n})` };
      }),
    [counts],
  );

  // Sorting isn't filtering: an empty tab sorted differently is still just empty.
  const filtered =
    Boolean(q) ||
    [
      filters.rating,
      filters.verified,
      filters.has_media,
      filters.featured,
      filters.reported,
      filters.days,
    ].some((v) => v !== undefined);
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : undefined;

  const runBulk = async (bulk: ReviewBulkInput["action"]) => {
    try {
      const res = await action.mutateAsync({
        kind: "bulk",
        body: { ids: [...selected], action: bulk },
      });
      const n = res && "updated" in res ? res.updated : selected.size;
      const what = n === 1 ? "1 review" : `${n} reviews`;
      toast.success(
        {
          publish: `Published ${what}`,
          hide: `Hid ${what}`,
          spam: `Marked ${what} as spam`,
          pending: `Moved ${what} to Pending`,
          delete: `Deleted ${what}`,
          feature: `Featured ${what}`,
          unfeature: `Stopped featuring ${what}`,
        }[bulk],
      );
      setSelected(new Set());
      setConfirmBulkDelete(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't update the reviews");
    }
  };

  if (total === 0 && !list.isPending && !rows.length) {
    return (
      <>
        <Card>
          <EmptyState
            icon={<MessageSquareText />}
            title="No reviews yet"
            description="Reviews show here once customers start writing them. Moving from another reviews app? Import your reviews from its CSV export. You can also add reviews you've got by email or in person."
            action={
              canModerate && (
                <div className="flex flex-wrap justify-center gap-2">
                  <ImportButton kind="reviews" onDone={refresh} />
                  <Button onClick={() => setAdding(true)}>
                    <Plus aria-hidden />
                    Add review
                  </Button>
                </div>
              )
            }
          />
        </Card>
        <AddReviewDialog open={adding} onClose={() => setAdding(false)} />
      </>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-fg">Reviews</h2>
        {canModerate && (
          <div className="flex flex-wrap gap-2">
            <ImportButton kind="reviews" onDone={refresh} />
            <ExportButton path="/reviews/export.csv" />
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden />
              Add review
            </Button>
          </div>
        )}
      </div>

      <RatingSummary stats={stats.data} />

      {counts && counts.pending > 0 && activeTab !== "pending" && (
        <Alert
          tone="warning"
          title={`${counts.pending} review${counts.pending === 1 ? " is" : "s are"} waiting for approval`}
          action={
            <Button size="sm" variant="secondary" onClick={() => setTab("pending")}>
              Review them
            </Button>
          }
        />
      )}

      <Card>
        <div className="flex flex-col gap-2 border-b border-border p-2">
          <Tabs
            label="Review status"
            controls="reviews-panel"
            items={tabs}
            value={activeTab}
            onChange={setTab}
          />
          <div className="flex flex-wrap items-center gap-2" role="search">
            <div className="relative min-w-0 flex-1 basis-60">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
              />
              <Input
                type="search"
                aria-label="Search reviews"
                placeholder="Search by name, email, text or product"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8"
              />
            </div>
            <Select
              aria-label="Filter by rating"
              className="w-32"
              value={filters.rating ?? ""}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  rating: e.target.value ? Number(e.target.value) : undefined,
                }))
              }
            >
              <option value="">All ratings</option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} star{n === 1 ? "" : "s"}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter by type"
              className="w-40"
              value={
                filters.verified
                  ? "verified"
                  : filters.has_media
                    ? "media"
                    : filters.featured
                      ? "featured"
                      : filters.reported
                        ? "reported"
                        : ""
              }
              onChange={(e) => {
                const v = e.target.value;
                setFilters((f) => ({
                  ...f,
                  verified: v === "verified" ? true : undefined,
                  has_media: v === "media" ? true : undefined,
                  featured: v === "featured" ? true : undefined,
                  reported: v === "reported" ? true : undefined,
                }));
              }}
            >
              <option value="">All reviews</option>
              <option value="verified">Verified buyers</option>
              <option value="media">With photos or video</option>
              <option value="featured">Featured</option>
              <option value="reported">Reported by shoppers</option>
            </Select>
            <Select
              aria-label="Filter by date"
              className="w-36"
              value={filters.days ?? ""}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  days: e.target.value ? Number(e.target.value) : undefined,
                }))
              }
            >
              <option value="">Any time</option>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </Select>
            <Select
              aria-label="Sort reviews"
              className="w-36"
              value={filters.sort}
              onChange={(e) =>
                setFilters((f) => ({ ...f, sort: e.target.value as Filters["sort"] }))
              }
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="highest">Highest rated</option>
              <option value="lowest">Lowest rated</option>
            </Select>
          </div>
        </div>

        <div
          id="reviews-panel"
          aria-busy={list.isFetching || undefined}
          className={list.isPlaceholderData ? "opacity-60" : undefined}
        >
          {canModerate && rows.length > 0 && (
            <div className="flex items-center gap-3 border-b border-border px-4 py-2 text-sm text-fg-muted">
              <input
                type="checkbox"
                aria-label="Select all reviews on this page"
                className="size-4 accent-primary"
                checked={selected.size === rows.length}
                ref={(el) => {
                  if (el) el.indeterminate = selected.size > 0 && selected.size < rows.length;
                }}
                onChange={(e) =>
                  setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())
                }
              />
              <span>{selected.size ? `${selected.size} selected` : "Select all"}</span>
            </div>
          )}

          {list.isPending ? (
            <div className="space-y-4 p-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-24" />
              ))}
            </div>
          ) : list.isError ? (
            <div className="p-4">
              <Alert
                tone="danger"
                title="Couldn't load reviews"
                action={
                  <Button size="sm" variant="secondary" onClick={() => void list.refetch()}>
                    Try again
                  </Button>
                }
              >
                {list.error.message}
              </Alert>
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={<Search />}
              title={
                filtered
                  ? "No reviews match"
                  : `No ${activeTab === "all" ? "" : STATUS_LABEL[activeTab as ReviewStatus].toLowerCase() + " "}reviews`
              }
              description={
                filtered
                  ? "Try a different search or clear the filters."
                  : activeTab === "pending"
                    ? "You're all caught up."
                    : undefined
              }
              action={
                filtered && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSearch("");
                      setFilters((f) => ({ ...NO_FILTERS, sort: f.sort }));
                    }}
                  >
                    Clear filters
                  </Button>
                )
              }
            />
          ) : (
            rows.map((r) => (
              <ReviewCard
                key={r.id}
                review={r}
                canModerate={canModerate}
                selected={selected.has(r.id)}
                onSelect={(on) =>
                  setSelected((s) => {
                    const next = new Set(s);
                    if (on) next.add(r.id);
                    else next.delete(r.id);
                    return next;
                  })
                }
              />
            ))
          )}

          {list.data && list.data.meta.total > 0 && (
            <Pagination
              className="border-t border-border p-4"
              page={list.data.meta.page}
              pageSize={list.data.meta.page_size}
              total={list.data.meta.total}
              totalPages={list.data.meta.total_pages}
              pageSizes={PAGE_SIZES}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          )}
        </div>
      </Card>

      {selected.size > 0 && (
        <div
          role="region"
          aria-label="Bulk actions"
          className="fixed inset-x-0 bottom-4 z-(--cf-z-sticky) mx-auto flex w-fit max-w-[calc(100vw-2rem)] flex-wrap items-center gap-2 rounded-xl bg-savebar-bg px-3 py-2 text-sm text-savebar-fg shadow-lg"
        >
          <span className="px-1 font-medium">{selected.size} selected</span>
          <Button
            size="sm"
            variant="secondary"
            loading={action.isPending}
            onClick={() => void runBulk("publish")}
          >
            Publish
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={action.isPending}
            onClick={() => void runBulk("hide")}
          >
            Hide
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={action.isPending}
            onClick={() => void runBulk("spam")}
          >
            Mark as spam
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={action.isPending}
            onClick={() => setConfirmBulkDelete(true)}
          >
            Delete
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-savebar-fg hover:bg-white/10 hover:text-white"
            onClick={() => setSelected(new Set())}
          >
            Clear
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirmBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
        onConfirm={() => void runBulk("delete")}
        title={`Delete ${selected.size} review${selected.size === 1 ? "" : "s"}?`}
        description="They and their photos will be deleted for good. To take reviews off your store but keep them, hide them instead."
        confirmLabel="Delete reviews"
        destructive
        pending={action.isPending}
      />
      <AddReviewDialog open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

/** Average, stars and a bar per rating, for published reviews. */
export function RatingSummary({ stats }: { stats: ReviewStats | undefined }) {
  if (!stats) return <Skeleton className="h-36 rounded-xl" />;
  const max = Math.max(1, ...stats.by_rating);
  return (
    <Card>
      <section
        aria-label="Rating summary"
        className="grid gap-6 p-5 sm:grid-cols-[auto_1fr] sm:items-center"
      >
        <div className="flex flex-col items-start gap-1 sm:min-w-44 sm:border-r sm:border-border sm:pr-6">
          <p className="text-4xl font-semibold tabular-nums text-fg">
            {stats.published ? formatRating(Number(stats.average.toFixed(1))) : "–"}
          </p>
          <Stars rating={stats.average} size="md" />
          <p className="text-sm text-fg-muted">
            Based on {stats.published} published review{stats.published === 1 ? "" : "s"}
          </p>
        </div>
        <ul aria-label="Reviews by rating" className="space-y-1.5">
          {[5, 4, 3, 2, 1].map((n) => {
            const count = stats.by_rating[n - 1]!;
            return (
              <li key={n} className="flex items-center gap-3 text-sm">
                <span className="w-12 shrink-0 text-fg-muted">
                  {n} star{n === 1 ? "" : "s"}
                </span>
                <span
                  aria-hidden
                  className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken"
                >
                  <span
                    className="block h-full rounded-full bg-rating"
                    style={{ width: `${(count / max) * 100}%` }}
                  />
                </span>
                <span className="w-10 shrink-0 text-right tabular-nums text-fg">{count}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </Card>
  );
}
